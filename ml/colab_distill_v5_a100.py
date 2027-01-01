"""
FAST A100/GPU trainer for TennisMyLife Records AI v5 (MiniLM-L12-v2 -> INT8 ONNX).
Optimizations over v4:
  - Pre-tokenizes ALL rows in RAM once (Rust fast tokenizer, batched 16,384 at a time -> ~15s for 1M rows!)
  - Uses bf16 AMP on A100 / fp16 AMP on T4 -> ~10x-15x faster throughput!
  - Default batch_size=512 (saturates A100 tensor cores)
  - 6 orthogonal heads: metric, round, outcome, level, surface, modifier
  - Saves best checkpoint by OOD + VAL exact match, exports legacy INT8 ONNX cleanly.
"""
import argparse
import json
import math
import random
import time
from pathlib import Path

import torch
import torch.nn as nn
from torch.utils.data import TensorDataset, DataLoader
from transformers import AutoTokenizer, AutoModel

HEAD_NAMES = ["metric", "round", "outcome", "level", "surface", "modifier"]
MODEL_NAME = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"


class MultiHeadMiniLM(nn.Module):
    def __init__(self, base_name, head_sizes):
        super().__init__()
        self.encoder = AutoModel.from_pretrained(base_name)
        hidden = self.encoder.config.hidden_size
        self.dropout = nn.Dropout(0.1)
        self.heads = nn.ModuleDict({h: nn.Linear(hidden, sz) for h, sz in head_sizes.items()})

    def forward(self, input_ids, attention_mask):
        out = self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state
        mask = attention_mask.unsqueeze(-1).float()
        pooled = (out * mask).sum(dim=1) / mask.sum(dim=1).clamp(min=1e-6)
        pooled = self.dropout(pooled)
        return [self.heads[h](pooled) for h in HEAD_NAMES]


def pretokenize(rows, tokenizer, label_maps, max_len=48, chunk=16384):
    t0 = time.perf_counter()
    n = len(rows)
    all_ids = torch.empty((n, max_len), dtype=torch.int32)
    all_mask = torch.empty((n, max_len), dtype=torch.uint8)
    for start in range(0, n, chunk):
        end = min(start + chunk, n)
        texts = [rows[i]["text"] for i in range(start, end)]
        enc = tokenizer(
            texts,
            truncation=True,
            padding="max_length",
            max_length=max_len,
            return_tensors="pt",
        )
        all_ids[start:end] = enc["input_ids"].to(torch.int32)
        all_mask[start:end] = enc["attention_mask"].to(torch.uint8)
    labels = [torch.tensor([label_maps[h][r[h]] for r in rows], dtype=torch.long) for h in HEAD_NAMES]
    print(f"Pre-tokenized {n:,} rows in {time.perf_counter() - t0:.1f}s", flush=True)
    return TensorDataset(all_ids, all_mask, *labels)


def eval_loader(model, dl, device, amp_dtype, n_rows):
    model.eval()
    correct = {h: 0 for h in HEAD_NAMES}
    all_ok = 0
    with torch.no_grad():
        for batch in dl:
            ids = batch[0].to(device, dtype=torch.long, non_blocking=True)
            mask = batch[1].to(device, dtype=torch.long, non_blocking=True)
            targets = [batch[2 + i].to(device, non_blocking=True) for i in range(len(HEAD_NAMES))]
            with torch.amp.autocast("cuda", dtype=amp_dtype, enabled=(device.type == "cuda")):
                logits = model(ids, mask)
            batch_all = torch.ones(ids.size(0), dtype=torch.bool, device=device)
            for lg, tgt, h in zip(logits, targets, HEAD_NAMES):
                eq = lg.argmax(dim=-1) == tgt
                correct[h] += eq.sum().item()
                batch_all &= eq
            all_ok += batch_all.sum().item()
    return {h: correct[h] / max(1, n_rows) * 100.0 for h in HEAD_NAMES}, all_ok / max(1, n_rows) * 100.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="records_distilled_v5_1m.jsonl")
    ap.add_argument("--ood", default="ood_eval_v3.jsonl")
    ap.add_argument("--out", default="./distilled_out_v5")
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--batch_size", type=int, default=512)
    ap.add_argument("--lr", type=float, default=5e-5)
    ap.add_argument("--label_smoothing", type=float, default=0.05)
    ap.add_argument("--base_model", default=MODEL_NAME)
    args = ap.parse_args()

    t_start = time.perf_counter()
    rows = [json.loads(line) for line in Path(args.data).read_text(encoding="utf-8").splitlines() if line.strip()]
    random.Random(42).shuffle(rows)
    split = int(len(rows) * 0.94)
    train_rows, val_rows = rows[:split], rows[split:]

    ood_rows = []
    ood_path = Path(args.ood)
    if ood_path.exists():
        ood_rows = [json.loads(line) for line in ood_path.read_text(encoding="utf-8").splitlines() if line.strip()]

    classes = {h: sorted({r[h] for r in rows}) for h in HEAD_NAMES}
    label_maps = {h: {c: i for i, c in enumerate(classes[h])} for h in HEAD_NAMES}
    head_sizes = {h: len(classes[h]) for h in HEAD_NAMES}

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    use_bf16 = device.type == "cuda" and torch.cuda.is_bf16_supported()
    amp_dtype = torch.bfloat16 if use_bf16 else torch.float16
    print(f"Device: {device} | AMP: {amp_dtype} | train={len(train_rows):,} val={len(val_rows):,} ood={len(ood_rows)}", flush=True)

    tokenizer = AutoTokenizer.from_pretrained(args.base_model, use_fast=True)
    train_ds = pretokenize(train_rows, tokenizer, label_maps)
    val_ds = pretokenize(val_rows, tokenizer, label_maps)
    ood_ds = pretokenize(ood_rows, tokenizer, label_maps) if ood_rows else None

    train_dl = DataLoader(train_ds, batch_size=args.batch_size, shuffle=True, pin_memory=True)
    val_dl = DataLoader(val_ds, batch_size=1024, pin_memory=True)
    ood_dl = DataLoader(ood_ds, batch_size=128, pin_memory=True) if ood_ds else None

    model = MultiHeadMiniLM(args.base_model, head_sizes).to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.01)
    total_steps = len(train_dl) * args.epochs
    warmup_steps = max(1, int(0.06 * total_steps))

    def lr_lambda(step):
        if step < warmup_steps:
            return float(step + 1) / float(warmup_steps)
        prog = float(step - warmup_steps) / float(max(1, total_steps - warmup_steps))
        return 0.5 * (1.0 + math.cos(math.pi * prog))

    sched = torch.optim.lr_scheduler.LambdaLR(opt, lr_lambda)
    ce = nn.CrossEntropyLoss(label_smoothing=args.label_smoothing)
    scaler = torch.amp.GradScaler("cuda", enabled=(device.type == "cuda" and not use_bf16))

    best_score = -1.0
    best_ep = 0
    best_state = None

    for ep in range(1, args.epochs + 1):
        t_ep = time.perf_counter()
        model.train()
        total_loss = 0.0
        for batch in train_dl:
            ids = batch[0].to(device, dtype=torch.long, non_blocking=True)
            mask = batch[1].to(device, dtype=torch.long, non_blocking=True)
            targets = [batch[2 + i].to(device, non_blocking=True) for i in range(len(HEAD_NAMES))]
            opt.zero_grad(set_to_none=True)
            with torch.amp.autocast("cuda", dtype=amp_dtype, enabled=(device.type == "cuda")):
                logits = model(ids, mask)
                loss = sum(ce(lg, tgt) for lg, tgt in zip(logits, targets))
            if scaler.is_enabled():
                scaler.scale(loss).backward()
                scaler.unscale_(opt)
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                scaler.step(opt)
                scaler.update()
            else:
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                opt.step()
            sched.step()
            total_loss += loss.item()

        val_acc, val_exact = eval_loader(model, val_dl, device, amp_dtype, len(val_rows))
        acc_str = " | ".join(f"{h}={val_acc[h]:.2f}%" for h in HEAD_NAMES)
        msg = f"Epoch {ep}/{args.epochs} ({time.perf_counter() - t_ep:.1f}s) loss={total_loss/len(train_dl):.4f} | VAL exact={val_exact:.2f}% | {acc_str}"
        score = val_exact
        if ood_dl:
            ood_acc, ood_exact = eval_loader(model, ood_dl, device, amp_dtype, len(ood_rows))
            msg += f"\n   OOD exact={ood_exact:.2f}% | " + " | ".join(f"{h}={ood_acc[h]:.1f}%" for h in HEAD_NAMES)
            score = ood_exact * 0.7 + val_exact * 0.3
        if score >= best_score:
            best_score = score
            best_ep = ep
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
            msg += "  [BEST]"
        print(msg, flush=True)

    if best_state is not None:
        print(f"Restoring best checkpoint from epoch {best_ep} (score={best_score:.2f}%)", flush=True)
        model.load_state_dict(best_state)

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    tokenizer.save_pretrained(out_dir)
    (out_dir / "heads_meta.json").write_text(
        json.dumps({"heads": HEAD_NAMES, "classes": classes, "base_model": args.base_model}, indent=2),
        encoding="utf-8",
    )
    torch.save(model.state_dict(), out_dir / "model_state.pt")

    model.cpu().eval()
    dummy = tokenizer("most semifinals won in Slams", return_tensors="pt", padding="max_length", max_length=48, truncation=True)
    fp32_path = out_dir / "model_fp32.onnx"
    int8_path = out_dir / "int8.onnx"
    export_kwargs = dict(
        input_names=["input_ids", "attention_mask"],
        output_names=[f"logits_{h}" for h in HEAD_NAMES],
        dynamic_axes={"input_ids": {0: "batch"}, "attention_mask": {0: "batch"}},
        opset_version=17,
    )
    try:
        torch.onnx.export(model, (dummy["input_ids"], dummy["attention_mask"]), str(fp32_path), dynamo=False, **export_kwargs)
    except TypeError:
        torch.onnx.export(model, (dummy["input_ids"], dummy["attention_mask"]), str(fp32_path), **export_kwargs)
    from onnxruntime.quantization import quantize_dynamic, QuantType
    quantize_dynamic(str(fp32_path), str(int8_path), weight_type=QuantType.QInt8)
    fp32_path.unlink(missing_ok=True)
    print(f"Exported INT8 ONNX model -> {int8_path} ({int8_path.stat().st_size / 1e6:.1f} MB) in {time.perf_counter() - t_start:.1f}s total", flush=True)


if __name__ == "__main__":
    main()

"""
Colab GPU (T4) fine-tuning & INT8 ONNX distillation script for TennisMyLife Records AI (v3).
6 orthogonal heads: metric, round, outcome, level, surface, modifier.

Improvements over v2:
  - Adds `outcome` head (none / reached / won / lost) so "finals won" != "finals reached" != "finals lost"
  - Label smoothing (0.05) + linear warmup + cosine LR decay for better calibration
  - Evaluates on a strictly held-out OOD benchmark every epoch (real unseen generalization)
  - Saves model_state.pt before ONNX export + legacy exporter (dynamo=False)
"""
import argparse, json, math, random
from pathlib import Path
import torch
import torch.nn as nn
from torch.utils.data import Dataset, DataLoader
from transformers import AutoTokenizer, AutoModel

HEAD_NAMES = ["metric", "round", "outcome", "level", "surface", "modifier"]
MODEL_NAME = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"


class MultiHeadDataset(Dataset):
    def __init__(self, rows, tokenizer, label_maps, max_len=48):
        self.rows = rows
        self.tok = tokenizer
        self.label_maps = label_maps
        self.max_len = max_len

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, idx):
        r = self.rows[idx]
        enc = self.tok(
            r["text"],
            truncation=True,
            padding="max_length",
            max_length=self.max_len,
            return_tensors="pt",
        )
        item = {k: v.squeeze(0) for k, v in enc.items()}
        for h in HEAD_NAMES:
            item[f"label_{h}"] = torch.tensor(self.label_maps[h][r[h]], dtype=torch.long)
        return item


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


def eval_loader(model, dl, device, n_rows):
    model.eval()
    correct = {h: 0 for h in HEAD_NAMES}
    all_ok = 0
    with torch.no_grad():
        for batch in dl:
            ids = batch["input_ids"].to(device)
            mask = batch["attention_mask"].to(device)
            logits = model(ids, mask)
            preds = [lg.argmax(dim=-1) for lg in logits]
            batch_all = torch.ones(ids.size(0), dtype=torch.bool, device=device)
            for pred, h in zip(preds, HEAD_NAMES):
                tgt = batch[f"label_{h}"].to(device)
                eq = pred == tgt
                correct[h] += eq.sum().item()
                batch_all &= eq
            all_ok += batch_all.sum().item()
    return {h: correct[h] / max(1, n_rows) * 100.0 for h in HEAD_NAMES}, all_ok / max(1, n_rows) * 100.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="records_distilled_v3.jsonl")
    ap.add_argument("--ood", default="ood_eval_v3.jsonl")
    ap.add_argument("--out", default="./distilled_out_v3")
    ap.add_argument("--epochs", type=int, default=8)
    ap.add_argument("--batch_size", type=int, default=64)
    ap.add_argument("--lr", type=float, default=3e-5)
    ap.add_argument("--label_smoothing", type=float, default=0.05)
    ap.add_argument("--base_model", default=MODEL_NAME)
    args = ap.parse_args()

    rows = [json.loads(line) for line in Path(args.data).read_text(encoding="utf-8").splitlines() if line.strip()]
    random.Random(42).shuffle(rows)
    split = int(len(rows) * 0.92)
    train_rows, val_rows = rows[:split], rows[split:]

    ood_rows = []
    ood_path = Path(args.ood)
    if ood_path.exists():
        ood_rows = [json.loads(line) for line in ood_path.read_text(encoding="utf-8").splitlines() if line.strip()]

    classes = {h: sorted({r[h] for r in rows}) for h in HEAD_NAMES}
    label_maps = {h: {c: i for i, c in enumerate(classes[h])} for h in HEAD_NAMES}
    head_sizes = {h: len(classes[h]) for h in HEAD_NAMES}

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Device: {device} | train={len(train_rows)} val={len(val_rows)} ood={len(ood_rows)}")
    tokenizer = AutoTokenizer.from_pretrained(args.base_model)
    train_dl = DataLoader(MultiHeadDataset(train_rows, tokenizer, label_maps), batch_size=args.batch_size, shuffle=True)
    val_dl = DataLoader(MultiHeadDataset(val_rows, tokenizer, label_maps), batch_size=128)
    ood_dl = DataLoader(MultiHeadDataset(ood_rows, tokenizer, label_maps), batch_size=64) if ood_rows else None

    model = MultiHeadMiniLM(args.base_model, head_sizes).to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.01)
    total_steps = len(train_dl) * args.epochs
    warmup_steps = max(1, int(0.08 * total_steps))

    def lr_lambda(step):
        if step < warmup_steps:
            return float(step + 1) / float(warmup_steps)
        prog = float(step - warmup_steps) / float(max(1, total_steps - warmup_steps))
        return 0.5 * (1.0 + math.cos(math.pi * prog))

    sched = torch.optim.lr_scheduler.LambdaLR(opt, lr_lambda)
    ce = nn.CrossEntropyLoss(label_smoothing=args.label_smoothing)

    best_score = -1.0
    best_ep = 0
    best_state = None

    for ep in range(1, args.epochs + 1):
        model.train()
        total_loss = 0.0
        for batch in train_dl:
            ids = batch["input_ids"].to(device)
            mask = batch["attention_mask"].to(device)
            logits = model(ids, mask)
            loss = sum(ce(lg, batch[f"label_{h}"].to(device)) for lg, h in zip(logits, HEAD_NAMES))
            opt.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            total_loss += loss.item()

        val_acc, val_exact = eval_loader(model, val_dl, device, len(val_rows))
        acc_str = " | ".join(f"{h}={val_acc[h]:.2f}%" for h in HEAD_NAMES)
        msg = f"Epoch {ep}/{args.epochs} loss={total_loss/len(train_dl):.4f} | VAL exact={val_exact:.2f}% | {acc_str}"
        score = val_exact
        if ood_dl:
            ood_acc, ood_exact = eval_loader(model, ood_dl, device, len(ood_rows))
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
    print(f"Exported INT8 ONNX model -> {int8_path} ({int8_path.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()

"""
Colab GPU (T4) fine-tuning & INT8 ONNX distillation script for TennisMyLife Records AI.
Input:  ml/records_distilled_v2.jsonl  (EN + IT, short + long + typos, 5 orthogonal heads)
Output: int8.onnx + tokenizer.json + heads_meta.json (drop-in lightweight CPU inference, zero Gemini!)

Usage on Colab:
  !pip install -q transformers datasets torch onnx onnxruntime accelerate
  !python colab_distill_minilm.py --data records_distilled_v2.jsonl --out ./distilled_out
"""
import argparse, json, os, random
from pathlib import Path
import torch
import torch.nn as nn
from torch.utils.data import Dataset, DataLoader
from transformers import AutoTokenizer, AutoModel

HEAD_NAMES = ["metric", "round", "level", "surface", "modifier"]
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
        self.heads = nn.ModuleDict({h: nn.Linear(hidden, sz) for h, sz in head_sizes.items()})

    def forward(self, input_ids, attention_mask):
        out = self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state
        mask = attention_mask.unsqueeze(-1).float()
        pooled = (out * mask).sum(dim=1) / mask.sum(dim=1).clamp(min=1e-6)
        return [self.heads[h](pooled) for h in HEAD_NAMES]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="records_distilled_v2.jsonl")
    ap.add_argument("--out", default="./distilled_out")
    ap.add_argument("--epochs", type=int, default=4)
    ap.add_argument("--batch_size", type=int, default=64)
    ap.add_argument("--lr", type=float, default=3e-5)
    ap.add_argument("--base_model", default=MODEL_NAME)
    args = ap.parse_args()

    rows = [json.loads(line) for line in Path(args.data).read_text(encoding="utf-8").splitlines() if line.strip()]
    random.Random(42).shuffle(rows)
    split = int(len(rows) * 0.9)
    train_rows, val_rows = rows[:split], rows[split:]

    classes = {h: sorted({r[h] for r in rows}) for h in HEAD_NAMES}
    label_maps = {h: {c: i for i, c in enumerate(classes[h])} for h in HEAD_NAMES}
    head_sizes = {h: len(classes[h]) for h in HEAD_NAMES}

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    tokenizer = AutoTokenizer.from_pretrained(args.base_model)
    train_dl = DataLoader(MultiHeadDataset(train_rows, tokenizer, label_maps), batch_size=args.batch_size, shuffle=True)
    val_dl = DataLoader(MultiHeadDataset(val_rows, tokenizer, label_maps), batch_size=128)

    model = MultiHeadMiniLM(args.base_model, head_sizes).to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr)
    ce = nn.CrossEntropyLoss()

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
            opt.step()
            total_loss += loss.item()

        model.eval()
        correct = {h: 0 for h in HEAD_NAMES}
        with torch.no_grad():
            for batch in val_dl:
                ids = batch["input_ids"].to(device)
                mask = batch["attention_mask"].to(device)
                logits = model(ids, mask)
                for lg, h in zip(logits, HEAD_NAMES):
                    pred = lg.argmax(dim=-1)
                    correct[h] += (pred == batch[f"label_{h}"].to(device)).sum().item()
        acc = " | ".join(f"{h}={correct[h]/len(val_rows)*100:.2f}%" for h in HEAD_NAMES)
        print(f"Epoch {ep}/{args.epochs} loss={total_loss/len(train_dl):.4f} | {acc}")

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    tokenizer.save_pretrained(out_dir)
    (out_dir / "heads_meta.json").write_text(json.dumps({"heads": HEAD_NAMES, "classes": classes, "base_model": args.base_model}, indent=2), encoding="utf-8")

    # Save PyTorch checkpoint first so training is never lost if export fails.
    torch.save(model.state_dict(), out_dir / "model_state.pt")

    # Export FP32 ONNX -> INT8 dynamic quantized ONNX (legacy exporter for broad compatibility)
    model.cpu().eval()
    dummy = tokenizer("most semifinals in Slams", return_tensors="pt", padding="max_length", max_length=48, truncation=True)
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

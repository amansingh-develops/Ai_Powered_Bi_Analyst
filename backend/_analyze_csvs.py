"""Analyze both CSV files to understand structure and corruption."""
import pandas as pd
import json

output = {}

for label, path in [
    ("uncorrupted", r"c:\AiPoweredBiAnalyst\YouTube Content Creation(UnCoruupted).csv"),
    ("corrupted", r"c:\AiPoweredBiAnalyst\YouTube Content Creation(Coruupted).csv"),
]:
    try:
        df = pd.read_csv(path, encoding="latin-1", on_bad_lines="skip")
        cols_info = []
        for c in df.columns:
            cols_info.append({
                "name": c,
                "dtype": str(df[c].dtype),
                "nulls": int(df[c].isna().sum()),
                "sample": str(df[c].dropna().iloc[0]) if not df[c].dropna().empty else "N/A",
            })
        output[label] = {
            "rows": len(df),
            "cols": len(df.columns),
            "columns": cols_info,
            "first_row": df.iloc[0].to_dict() if len(df) > 0 else {},
        }
    except Exception as e:
        output[label] = {"error": str(e)}

out_path = r"c:\AiPoweredBiAnalyst\backend\_csv_analysis.json"
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(output, f, indent=2, default=str)
print(f"Saved to {out_path}")

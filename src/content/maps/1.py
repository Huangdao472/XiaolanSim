import json
import glob
import os

# 配置输入与输出目录（默认当前目录读取，输出到 fixed_maps 文件夹）
INPUT_PATTERN = "*.json"
OUTPUT_DIR = "D:\\program\\H5\\Xiaolan Game\\0.2.x\\project\\src\\content\\maps\\fixed_maps"
TARGET_W = 1200.0
TARGET_H = 720.0
PADDING_X = 90.0   # 左右留白，参考西海岸校区 X 最小值为 87.31
PADDING_Y = 60.0   # 上下留白，参考西海岸校区 Y 最小值为 58.49

def normalize_maps():
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    target_files = []

    # 1. 筛选需要修复的 4000x2400 地图，并统计所有关卡的全局坐标边界（保持各关相对位置一致）
    min_x, max_x = float('inf'), float('-inf')
    min_y, max_y = float('inf'), float('-inf')

    for filepath in sorted(glob.glob(INPUT_PATTERN)):
        with open(filepath, 'r', encoding='utf-8') as f:
            try:
                data = json.load(f)
            except Exception:
                continue

        coord_sys = data.get("coordinateSystem", {})
        if coord_sys.get("width") == 4000 and coord_sys.get("height") == 2400:
            target_files.append((filepath, data))
            
            # 统计站点与路径折点边界
            for st in data.get("stations", []):
                pos = st["position"]
                min_x, max_x = min(min_x, pos["x"]), max(max_x, pos["x"])
                min_y, max_y = min(min_y, pos["y"]), max(max_y, pos["y"])
            for edge in data.get("edges", []):
                for pt in edge.get("points", []):
                    min_x, max_x = min(min_x, pt["x"]), max(max_x, pt["x"])
                    min_y, max_y = min(min_y, pt["y"]), max(max_y, pt["y"])

    if not target_files:
        print("未找到需要转换的 4000x2400 关卡文件。")
        return

    # 2. 计算统一等比缩放系数，防止图形拉伸变形
    span_x = max_x - min_x
    span_y = max_y - min_y
    avail_w = TARGET_W - 2 * PADDING_X
    avail_h = TARGET_H - 2 * PADDING_Y
    scale = min(avail_w / span_x, avail_h / span_y)

    # 居中偏移量
    offset_x = (TARGET_W - span_x * scale) / 2.0
    offset_y = (TARGET_H - span_y * scale) / 2.0

    def tx(x):
        return round((x - min_x) * scale + offset_x, 2)

    def ty(y):
        return round((y - min_y) * scale + offset_y, 2)

    def ts(val):
        return round(val * scale, 2)

    # 3. 批量转换并保存
    for filepath, data in target_files:
        data["coordinateSystem"]["width"] = int(TARGET_W)
        data["coordinateSystem"]["height"] = int(TARGET_H)

        # 转换站点坐标
        for st in data.get("stations", []):
            st["position"]["x"] = tx(st["position"]["x"])
            st["position"]["y"] = ty(st["position"]["y"])

        # 转换路径折点坐标
        for edge in data.get("edges", []):
            for pt in edge.get("points", []):
                pt["x"] = tx(pt["x"])
                pt["y"] = ty(pt["y"])

        # 转换装饰物坐标与尺寸
        for deco in data.get("decorations", []):
            deco["x"] = tx(deco["x"])
            deco["y"] = ty(deco["y"])
            if "width" in deco:
                deco["width"] = ts(deco["width"])
            if "height" in deco:
                deco["height"] = ts(deco["height"])

        # 顺手修复 level-6.json 缺失的 complaintFailureMinutes 字段
        if "complaintFailureMinutes" not in data:
            data["complaintFailureMinutes"] = 20

        out_path = os.path.join(OUTPUT_DIR, os.path.basename(filepath))
        with open(out_path, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        print(f"已转换: {os.path.basename(filepath)} -> {out_path}")

    print(f"\n全部完成！统一缩放倍率: {scale:.4f}，已输出至 ./{OUTPUT_DIR}/")

if __name__ == "__main__":
    normalize_maps()
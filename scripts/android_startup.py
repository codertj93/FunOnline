"""测量隔离模拟器的 Android 系统冷启时间，失败单列，不采集应用日志。"""
from __future__ import annotations
import argparse
import csv
import math
import re
import subprocess
import sys

COMPONENT = 'app.funonline.development/.MainActivity'


def cold_start(serial: str) -> tuple[str, int | None]:
    """每次仅停止内测包，等待系统提供冷启回执。保留超时和非冷启样本。"""
    try:
        result = subprocess.run(
            ['adb', '-s', serial, 'shell', 'am', 'start', '-S', '-W', '-n', COMPONENT],
            capture_output=True, text=True, timeout=45, check=True)
    except subprocess.TimeoutExpired:
        return 'adb_timeout', None
    except subprocess.CalledProcessError:
        return 'adb_failed', None
    fields = dict(re.findall(r'^(\w+): (.+)$', result.stdout, re.MULTILINE))
    if fields.get('Status') != 'ok':
        return 'launch_failed', None
    if fields.get('LaunchState') != 'COLD' or fields.get('Activity') != COMPONENT:
        return 'unexpected_activity_or_state', None
    elapsed = fields.get('TotalTime', '')
    if not elapsed.isdecimal() or int(elapsed) <= 0:
        return 'invalid_duration', None
    return 'cold', int(elapsed)


def main() -> int:
    """输出逐次 CSV。缺样时禁止给出通过结论或从部分结果推算完整分位数。"""
    import time
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('serial')
    parser.add_argument('--runs', type=int, default=30)
    args = parser.parse_args()
    if not re.fullmatch(r'emulator-\d+', args.serial) or not 1 <= args.runs <= 100:
        parser.error('请指定模拟器及 1–100 次测量')
    times: list[int] = []
    out = csv.writer(sys.stdout, lineterminator='\n')
    out.writerow(['run', 'status', 'android_total_ms'])
    for i in range(args.runs):
        if i:
            time.sleep(3)
        status, elapsed = cold_start(args.serial)
        out.writerow([i + 1, status, elapsed])
        sys.stdout.flush()
        if elapsed is not None:
            times.append(elapsed)
    if len(times) != args.runs:
        sys.stderr.write(f'失败 {args.runs - len(times)}/{args.runs}，不汇总分位数。\n')
        return 1
    if len(times) >= 30:
        p75 = sorted(times)[math.ceil(len(times) * 0.75) - 1]
        sys.stderr.write(f'Android 系统冷启 P75 为 {p75} ms，未测首屏可交互时间。\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())

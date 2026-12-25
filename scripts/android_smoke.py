"""仅验证前台开发包。通过无障碍标签导航，不保存页面树或用户内容。"""
import argparse
import re
import subprocess
import time
from xml.etree import ElementTree as ET

PACKAGE = 'app.funonline.development'


def adb(serial: str, *args: str) -> str:
    """指定单个模拟器，避免多设备时误操作真机。"""
    return subprocess.run(['adb', '-s', serial, *args], check=True,
                          capture_output=True, text=True, timeout=25).stdout


def locate(serial: str, label: str, clickable: bool = False) -> tuple[int, int]:
    """等待目标页面就绪。只允许操作本应用提供的唯一可点击节点。"""
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline:
        xml = adb(serial, 'exec-out', 'uiautomator', 'dump', '/dev/tty')
        end = '</hierarchy>'
        if end not in xml:
            time.sleep(1)
            continue
        tree = ET.fromstring(xml.split(end, 1)[0] + end)
        hits = [node for node in tree.iter('node') if node.get('package') == PACKAGE
                and label in (node.get('text'), node.get('content-desc'))
                and (not clickable or node.get('clickable') == node.get('enabled') == 'true')]
        if not hits:
            time.sleep(1)
            continue
        if clickable and len(hits) != 1:
            raise RuntimeError('目标不唯一：' + label)
        bounds = re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', hits[0].get('bounds', ''))
        if not bounds:
            raise ValueError('无有效边界：' + label)
        left, top, right, bottom = map(int, bounds.groups())
        return (left + right) // 2, (top + bottom) // 2
    raise TimeoutError('未找到：' + label)


def main() -> None:
    """从任一底栏首页进入四栏和存储页，再验证系统返回。"""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('serial')
    serial = parser.parse_args().serial
    if not re.fullmatch(r'emulator-\d+', serial):
        parser.error('仅支持 Android 模拟器')
    for tab, expected in [('画报', '壁纸库'), ('阅读', '选择频道'),
                          ('乐库', '播放队列'), ('我的', '我的收藏'),
                          ('设置', '存储管理'), ('存储管理', '本次启动的异常计数')]:
        x, y = locate(serial, tab, True)
        adb(serial, 'shell', 'input', 'tap', str(x), str(y))
        locate(serial, expected)
    adb(serial, 'shell', 'input', 'keyevent', 'KEYCODE_BACK')
    locate(serial, '存储管理')
    adb(serial, 'shell', 'input', 'keyevent', 'KEYCODE_BACK')
    locate(serial, '我的收藏')


if __name__ == '__main__':
    main()

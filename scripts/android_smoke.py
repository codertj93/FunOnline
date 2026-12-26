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


def bounds(node: ET.Element) -> tuple[int, int, int, int]:
    """忽略应用外的窗口坐标，缺少边界时禁止点击。"""
    match = re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', node.get('bounds', ''))
    if not match:
        raise ValueError('无有效边界')
    left, top, right, bottom = map(int, match.groups())
    return left, top, right, bottom


def locate(serial: str, label: str, clickable: bool = False) -> tuple[int, int]:
    """等待目标页面就绪。只允许操作本应用提供的唯一可点击节点。"""
    deadline = time.monotonic() + 40
    scrolls = 0
    previous: tuple[int, int] | None = None
    while time.monotonic() < deadline:
        xml = adb(serial, 'exec-out', 'uiautomator', 'dump', '/dev/tty')
        end = '</hierarchy>'
        if end not in xml:
            time.sleep(1)
            continue
        tree = ET.fromstring(xml.split(end, 1)[0] + end)
        visible = [n for n in tree.iter('node') if n.get('package') == PACKAGE]
        if not visible:
            time.sleep(1)
            continue
        _, _, _, height = bounds(visible[0])
        hits = [node for node in visible
                if label in (node.get('text'), node.get('content-desc'))
                and (not clickable or node.get('clickable') == node.get('enabled') == 'true')]
        # 设置页新增多组偏好，底部一部分可见的行可能被系统手势区遮住。
        if label == '存储管理':
            hits = [node for node in hits if bounds(node)[3] < height * 0.94]
        if not hits:
            if label in ('存储管理', '本次启动的异常计数') and scrolls < 4:
                for area in visible:
                    if area.get('scrollable') != 'true':
                        continue
                    left, top, right, bottom = bounds(area)
                    if bottom - top < right - left:
                        continue
                    x = str((left + right) // 2)
                    margin = (bottom - top) // 5
                    adb(serial, 'shell', 'input', 'swipe', x, str(bottom - margin),
                        x, str(top + margin), '400')
                    scrolls += 1
                    break
            time.sleep(1)
            continue
        if clickable and len(hits) != 1:
            raise RuntimeError('目标不唯一：' + label)
        left, top, right, bottom = bounds(hits[0])
        center = ((left + right) // 2, (top + bottom) // 2)
        if clickable and label == '存储管理' and previous != center:
            previous = center
            continue
        return center
    raise TimeoutError('未找到：' + label)


def main() -> None:
    """从任一底栏首页进入四栏和存储页，再验证系统返回。"""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('serial')
    serial = parser.parse_args().serial
    if not re.fullmatch(r'emulator-\d+', serial):
        parser.error('仅支持 Android 模拟器')
    for tab, expected in [('画报', '壁纸库'), ('阅读', '选择频道'),
                          ('乐库', '播放队列'), ('我的', '最近浏览'),
                          ('设置', '存储管理'), ('存储管理', '本次启动的异常计数')]:
        x, y = locate(serial, tab, True)
        adb(serial, 'shell', 'input', 'tap', str(x), str(y))
        locate(serial, expected)
    adb(serial, 'shell', 'input', 'keyevent', 'KEYCODE_BACK')
    locate(serial, '存储管理')
    adb(serial, 'shell', 'input', 'keyevent', 'KEYCODE_BACK')
    locate(serial, '最近浏览')


if __name__ == '__main__':
    main()

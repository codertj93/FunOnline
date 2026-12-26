"""T12 · 关联 Android 预览包、构建输入和蒲公英公开版本，防止同版本旧包被误提交。"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
from zipfile import BadZipFile, ZipFile

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'dist/apk'
RECEIPT = OUTPUT / 'preview.json'
DISTRIBUTION = OUTPUT / 'distribution.json'
PAGE = 'https://www.pgyer.com/suishenhuabao'

INPUTS = ('src', 'assets', 'modules', 'plugins', 'app.config.ts', 'package.json',
          'package-lock.json', 'tsconfig.json', 'eas.json', 'metro.config.*', 'babel.config.*')


def source_digest() -> str:
    """按文件名和内容摘要核对构建输入，覆盖未提交的新文件，不把文档修改算作客户端更新。"""
    names = subprocess.check_output(
        ['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--',
         *INPUTS],
        cwd=ROOT,
    )
    result = hashlib.sha256()
    for name in sorted(set(names.split(b'\0')) - {b''}):
        path = ROOT / name.decode()
        if path.is_file():
            result.update(name + b'\0' + hashlib.sha256(path.read_bytes()).digest())
    return result.hexdigest()


def package_info() -> dict[str, str]:
    """只接受归档目录中唯一的 preview APK，调试包无法提供分发凭证。"""
    files = list(OUTPUT.glob('*.apk'))
    if len(files) != 1 or not files[0].name.startswith('FunOnline-preview-'):
        raise ValueError('请先构建唯一的 Android preview APK')
    return {'source': source_digest(), 'apk': hashlib.sha256(files[0].read_bytes()).hexdigest()}


def record_build(before: str) -> None:
    """构建前后源码必须相同，避免将构建期间的改动错误标记为已打包。"""
    info = package_info()
    if info['source'] != before:
        raise ValueError('打包期间客户端文件发生变化，请重新打包')
    RECEIPT.write_text(json.dumps(info) + '\n', encoding='utf-8')


def candidate() -> tuple[Path, dict[str, str], str, int]:
    """仅允许分发与当前客户端及构建凭证一致的预览 APK。"""
    current_info = package_info()
    if not RECEIPT.is_file() or json.loads(RECEIPT.read_text()) != current_info:
        raise ValueError('构建凭证缺失或源码、APK 有变动，请重新打包')
    apk = next(OUTPUT.glob('*.apk'))
    with ZipFile(apk) as archive:
        config = json.loads(archive.read('assets/app.config'))
    version = config['version']
    build = config['android']['versionCode']
    if (config['android']['package'] != 'app.funonline.preview'
            or config['extra']['androidBuild'] != build or config['extra']['androidDownloadUrl'] != PAGE):
        raise ValueError('APK 包名、构建号或下载地址与预览配置不一致')
    if not isinstance(version, str) or not isinstance(build, int) or build < 1:
        raise ValueError('无效的 APK 版本信息')
    return apk, current_info, version, build


def public_release(version: str, build: int) -> tuple[str, str]:
    """仅核对固定公开短链，不需要向 Git 钩子提供分发凭据。"""
    html = subprocess.check_output(
        ['curl', '-fsS', '--max-time', '15', '--retry', '1', '-H', 'Cache-Control: no-cache', PAGE],
        text=True,
    )
    current = re.search(r'版本：\s*([\d.]+)\s*\(build\s+(\d+)\)', html, re.I)
    size = re.search(r'大小：\s*([\d.]+)\s*MB', html)
    if not current or current.groups() != (version, str(build)) or not size:
        raise ValueError(f'蒲公英当前公开版本与 APK v{version} Build {build} 不一致或无法核实')
    identity = re.search(r"\baKey\s*=\s*'([a-f0-9]{32})'", html)
    if not identity:
        raise ValueError('无法核对蒲公英当前版本标识')
    return hashlib.sha256(identity[1].encode()).hexdigest(), size[1]


def verify_distribution() -> None:
    """以实际上传回执区分同版本覆盖发布，避免只看版本号误判。"""
    _, info, version, build = candidate()
    identity, size = public_release(version, build)
    if not DISTRIBUTION.is_file() or json.loads(DISTRIBUTION.read_text()) != {
        **info, 'publicBuild': identity,
    }:
        raise ValueError('蒲公英当前版本与本地分发回执不符，或缺少回执')
    line = f'v{version} Build {build}** · {size} MB'
    if not any(PAGE in row and line in row for row in (ROOT / 'README.md').read_text().splitlines()):
        raise ValueError('请同步 README 下载链接、版本和包体大小')
    print(f'已核验本机源码、APK 及蒲公英公开版本 v{version} Build {build}')


def main() -> None:
    """生成本地构建凭证或在提交前验证已发布版本。"""
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--source', action='store_true')
    group.add_argument('--record', metavar='SOURCE')
    group.add_argument('--staged', action='store_true')
    args = parser.parse_args()
    if args.staged:
        # 部分暂存时，不能让工作区中尚未进入提交的客户端代码通过检查。
        paths = [*INPUTS, 'README.md']
        unstaged = subprocess.run(['git', 'diff', '--quiet', '--', *paths], cwd=ROOT)
        extras = subprocess.check_output(['git', 'ls-files', '--others', '--exclude-standard',
                                          '--', *paths], cwd=ROOT)
        if unstaged.returncode or extras:
            raise ValueError('暂存区与构建输入或 README 不一致，请核对待提交内容')
    if args.source:
        print(source_digest())
    elif args.record:
        record_build(args.record)
    else:
        verify_distribution()


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, BadZipFile, subprocess.CalledProcessError) as error:
        sys.exit(f'分发核验失败，禁止提交。{error}')

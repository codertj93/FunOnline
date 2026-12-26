"""T12 · 按需从 macOS 登录钥匙串读取凭据，仅向随身画报已有的 Android 预览渠道发布。"""
import argparse
import getpass
import hashlib
import http.client
import json
import re
import secrets
import subprocess
import sys
import time
from urllib.parse import urlencode, urlsplit
from zipfile import BadZipFile

import verify_distribution as release


def credential() -> str:
    """凭据仅在上传进程中使用，不经过命令行参数、环境变量或工作区文件。"""
    value = subprocess.check_output([
        '/usr/bin/security', 'find-generic-password', '-s', 'app.funonline.preview.pgyer',
        '-a', getpass.getuser(), '-w',
    ], text=True).strip()
    if not re.fullmatch('[a-fA-F0-9]{32}', value):
        raise ValueError('登录钥匙串中的蒲公英凭据格式无效')
    return value


def post(host: str, path: str, body: bytes, content_type: str) -> bytes:
    """使用固定 HTTPS 目标，不跟随重定向，也不回显含临时授权信息的响应。"""
    conn = http.client.HTTPSConnection(host, timeout=180)
    try:
        conn.request('POST', path, body, {'Content-Type': content_type})
        response = conn.getresponse()
        if response.status not in (200, 201, 204):
            raise ValueError(f'分发服务返回 HTTP {response.status}')
        return response.read(2 * 1024 * 1024)
    finally:
        conn.close()


def api(action: str, key: str, **fields: str) -> dict[str, object]:
    """密钥只发给蒲公英 API，错误仅显示状态码。"""
    raw = post('www.pgyer.com', '/apiv2/app/' + action,
               urlencode({'_api_key': key, **fields}).encode(), 'application/x-www-form-urlencoded')
    result = json.loads(raw)
    if not isinstance(result, dict) or result.get('code') != 0 or not isinstance(result.get('data'), dict):
        raise ValueError('蒲公英接口拒绝请求或响应格式异常，请核对账号与应用权限')
    return result['data']


def latest(key: str, app_id: str) -> dict[str, object]:
    """仅允许原应用、原短链和公开预览安装方式，配置变化时暂停发布。"""
    row = api('view', key, appKey=app_id)
    if (row.get('buildIdentifier') != 'app.funonline.preview'
            or row.get('buildShortcutUrl') != release.PAGE.rsplit('/', 1)[1]
            or str(row.get('buildIsLastest')) != '1' or str(row.get('buildInstallType')) != '1'
            or not re.fullmatch('[a-f0-9]{32}', str(row.get('buildKey')))
            or not str(row.get('buildVersionNo')).isdigit()):
        raise ValueError('当前应用或分发方式与预览配置不一致')
    return row


def upload(token: dict[str, object], data: bytes) -> None:
    """对象存储只接收短期上传参数和 APK，禁止传递长期密钥。"""
    url = urlsplit(str(token.get('endpoint')))
    fields = token.get('params')
    if (url.scheme != 'https' or not url.hostname or not url.hostname.endswith('.myqcloud.com')
            or url.username or url.password or url.query or not isinstance(fields, dict)):
        raise ValueError('蒲公英返回的上传地址或授权参数异常')
    boundary = secrets.token_hex(18)
    parts: list[bytes] = []
    for name in ('key', 'signature', 'x-cos-security-token'):
        field = fields.get(name)
        if not isinstance(field, str) or not field or '\n' in field or '\r' in field:
            raise ValueError('上传授权字段无效')
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{field}\r\n'.encode())
    parts.append((f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="preview.apk"\r\n'
                  'Content-Type: application/vnd.android.package-archive\r\n\r\n').encode())
    parts.extend([data, f'\r\n--{boundary}--\r\n'.encode()])
    post(url.hostname, url.path or '/', b''.join(parts), 'multipart/form-data; boundary=' + boundary)


def main() -> None:
    """默认只读。仅显式指定更新说明时上传一次，超时后禁止自动重传。"""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--publish', metavar='更新说明', help='确认发布高于当前构建号的预览包')
    args = parser.parse_args()
    app_id = subprocess.check_output(['git', 'config', '--local', 'funonline.pgyerAppId'],
                                     cwd=release.ROOT, text=True).strip()
    if not re.fullmatch('[a-f0-9]{32}', app_id):
        raise ValueError('本地 Git 配置缺少有效的蒲公英应用标识')
    key = credential()
    previous = latest(key, app_id)
    number = int(str(previous['buildVersionNo']))
    print(f'蒲公英当前预览版本 Build {number}')
    if args.publish is None:
        release.verify_distribution()
        return
    notes = args.publish.strip()
    apk, info, version, build = release.candidate()
    if key.lower() in notes.lower():
        raise ValueError('更新说明包含敏感信息，拒绝上传')
    if not notes or build <= number:
        raise ValueError('更新说明不能为空，构建号必须高于当前分发版本')
    data = apk.read_bytes()
    if hashlib.sha256(data).hexdigest() != info['apk']:
        raise ValueError('安装包已被替换')
    upload(api('getCOSToken', key, buildType='apk', buildUpdateDescription=notes), data)
    for _ in range(30):
        time.sleep(4)
        row = latest(key, app_id)
        if row['buildKey'] == previous['buildKey']:
            continue
        if (row.get('buildVersion') != version or str(row['buildVersionNo']) != str(build)
                or str(row.get('buildFileSize')) != str(len(data))
                or str(row.get('buildUpdateDescription')).strip() != notes):
            raise ValueError('发布回执与所选文件不符，请检查是否有其他发布')
        identity = hashlib.sha256(str(row['buildKey']).encode()).hexdigest()
        release.DISTRIBUTION.write_text(json.dumps({**info, 'publicBuild': identity}) + '\n')
        public, size = release.public_release(version, build)
        if public != identity:
            raise ValueError('公开页尚未同步，请稍后复核，不要重复上传')
        print(f'发布成功，v{version} Build {build} · {size} MB。请同步 README 后执行提交前核验。')
        return
    raise ValueError('已上传但未确认发布，请到后台核对，禁止自动重传')


if __name__ == '__main__':
    try:
        main()
    except (OSError, http.client.HTTPException, subprocess.CalledProcessError, BadZipFile,
            ValueError, KeyError, TypeError) as error:
        reason = str(error) if type(error) is ValueError else type(error).__name__
        sys.exit(f'蒲公英分发中止。{reason}')

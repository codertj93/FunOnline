"""T12 · 隔离钥匙串和外部服务，回归本地构建、发布和提交检查的失败分支。"""
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import publish_pgyer as publish
import verify_distribution as gate


class DistributionTests(unittest.TestCase):
    """所有 APK 均在临时目录生成，禁止访问实际分发渠道。"""

    def setUp(self) -> None:
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        root = Path(work.name)
        folders = patch.multiple(gate, ROOT=root, OUTPUT=root, RECEIPT=root / 'preview.json',
                                 DISTRIBUTION=root / 'distribution.json')
        folders.start()
        self.addCleanup(folders.stop)
        self.digest = patch.object(gate, 'source_digest', return_value='source')
        self.source = self.digest.start()
        self.addCleanup(self.digest.stop)
        self.apk = root / 'FunOnline-preview-sample.apk'
        with ZipFile(self.apk, 'w') as archive:
            archive.writestr('assets/app.config', json.dumps({
                'version': '1.2.3', 'android': {'versionCode': 5, 'package': 'app.funonline.preview'},
                'extra': {'androidBuild': 5, 'androidDownloadUrl': gate.PAGE},
            }))
        gate.record_build('source')
        self.identity = hashlib.sha256(('a' * 32).encode()).hexdigest()
        gate.DISTRIBUTION.write_text(json.dumps({**gate.package_info(), 'publicBuild': self.identity}))
        (root / 'README.md').write_text(gate.PAGE + ' **v1.2.3 Build 5** · 45.3 MB')

    def test_public_version_and_receipt(self) -> None:
        html = "版本：1.2.3 (build 5) 大小：45.3 MB aKey = '" + 'a' * 32 + "'"
        with patch.object(gate.subprocess, 'check_output', return_value=html) as response:
            gate.verify_distribution()
            for wrong in [html.replace('build 5', 'build 4'), html.replace('a' * 32, 'b' * 32),
                          html.replace('45.3', '45.1'), '']:
                response.return_value = wrong
                with self.assertRaises(ValueError):
                    gate.verify_distribution()
            response.return_value = html
            gate.DISTRIBUTION.unlink()
            with self.assertRaises(ValueError):
                gate.verify_distribution()

    def test_changed_sources_and_replaced_apk(self) -> None:
        self.source.return_value = 'new'
        with self.assertRaises(ValueError):
            gate.record_build('source')
        with self.assertRaises(ValueError):
            gate.candidate()
        self.source.return_value = 'source'
        self.apk.write_bytes(b'old')
        with self.assertRaises(ValueError):
            gate.candidate()

    def test_upload_only_once(self) -> None:
        old = {'buildVersionNo': '5', 'buildKey': 'a' * 32}
        new = {'buildVersionNo': '6', 'buildKey': 'b' * 32}
        with patch.object(sys, 'argv', ['publish', '--publish', '更新']), \
                patch.object(publish.subprocess, 'check_output', return_value='a' * 32), \
                patch.object(publish, 'credential', return_value='local-only'), \
                patch.object(publish, 'latest', side_effect=[old, new]), \
                patch.object(publish, 'upload') as uploader:
            for _ in range(2):
                with self.assertRaises(ValueError):
                    publish.main()
            uploader.assert_not_called()

    def test_reject_untrusted_upload_host(self) -> None:
        with patch.object(publish, 'post') as send:
            with self.assertRaises(ValueError):
                publish.upload({'endpoint': 'https://myqcloud.com.example.com'}, b'')
            send.assert_not_called()


if __name__ == '__main__':
    unittest.main()

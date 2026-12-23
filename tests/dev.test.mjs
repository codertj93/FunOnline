/** T12：用进程替身验证双端启动预检，不占真实端口、不操作开发机设备。 */
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import test from 'node:test'

// 覆盖空闲、错工程、非 Metro、超时、双监听与正常服务。
for (const [scenario, expected] of Object.entries({
  free:'free', foreign:'', other:'', timeout:'', multiple:'', ready:'ready',
})) {
  test('QA02 · Metro ' + scenario, () => {
    const result = spawnSync('bash', ['-c', `
      source scripts/dev/_env.sh
      lsof() {
        if [[ "$1" == -a ]]; then
          if [[ "$CASE" == foreign ]]; then echo n/other; else echo "n$(pwd -P)"; fi
        elif [[ "$CASE" == free ]]; then return 1
        elif [[ "$CASE" == multiple ]]; then printf '11\\n22\\n'
        else echo 11; fi
      }
      curl() {
        if [[ "$CASE" == timeout ]]; then return 28
        elif [[ "$CASE" == other ]]; then echo HTML
        else echo packager-status:running; fi
      }
      metro_state
    `], {encoding:'utf8',env:{...process.env, CASE:scenario,NVM_DIR:'/nonexistent'}})
    assert.equal(result.status,expected ? 0 : 1,result.stderr)
    assert.equal(result.stdout.trim(),expected)
    if (!expected) assert.match(result.stderr,/8081/)
  })
}

// 仅注入 SDK 探测结果，确保错误路径不触发模拟器、安装或真实端口映射。
for (const [name,message] of [['missing',/未检测到 Android SDK/],['offline',/设备离线/],['unauthorized',/设备离线/]]) {
  test('QA02 · Android '+name, () => {
    const result=spawnSync('bash',['-c',`
      lsof() { return 1; }
      adb() { [[ "$1" == devices ]] || exit 42; printf 'test-device\\t%s\\n' "$CASE"; }
      source scripts/dev/启动Android模拟器.command
    `,'scripts/dev/启动Android模拟器.command'],{
      encoding:'utf8',input:'\n',timeout:5000,
      env:{...process.env,HOME:'/nonexistent',NVM_DIR:'/nonexistent',ANDROID_HOME:name==='missing'?'':'/mock',CASE:name}
    })
    assert.equal(result.status,1,result.stderr)
    assert.match(result.stdout,message)
  })
}

test('QA02 · 无终端执行时保留原始退出码', () => {
  for (const code of [0, 7]) {
    const run = spawnSync('bash', ['-c', 'source scripts/dev/_env.sh; pause_exit "$1"', 'test', String(code)],
      { input: '', env: {...process.env, NVM_DIR: '/nonexistent'} })
    assert.equal(run.status, code)
  }
})

test('QA02 · 自动冷启使用四核，支持显式低核配置，拒绝额外参数', () => {
  for (const cores of ['', '2', '0', '4 -wipe-data']) {
    const result = spawnSync('bash', ['-c', `
      source scripts/dev/_env.sh
      nohup() { printf '%s\\n' "$@" >&3; }
      exec 3>&1
      launch_funonline_avd 'test phone'
      wait
    `], { encoding:'utf8', env:{...process.env, FUNONLINE_AVD_CORES: cores, NVM_DIR:'/nonexistent'} })
    if (cores === '' || cores === '2') {
      assert.equal(result.status,0)
      assert.deepEqual(result.stdout.trim().split('\n'),
        ['emulator','-avd','test phone','-cores',cores || '4','-no-snapshot','-no-boot-anim'])
    } else assert.equal(result.status,1)
  }
})

test('QA18 · 冷启测量拒绝真机序列号，系统超时保留失败行', () => {
  const run = spawnSync('python3', ['scripts/android_startup.py', 'physical', '--runs','1'], {encoding:'utf8'})
  assert.equal(run.status,2)
  const probe = spawnSync('python3', ['-B','-c', `
from scripts import android_startup as startup
from unittest.mock import patch
import sys
sys.argv=['startup','emulator-5554','--runs','1']
with patch('subprocess.run') as adb:
    adb.return_value.stdout='Status: timeout\\nWaitTime: 12345\\n'
    sys.exit(startup.main())
`], {encoding:'utf8'})
  assert.equal(probe.status,1)
  assert.match(probe.stdout,/1,launch_failed,/)
  assert.doesNotMatch(probe.stderr,/P75/)
})

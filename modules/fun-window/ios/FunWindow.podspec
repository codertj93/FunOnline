# 窗口分区探针只使用系统 UIKit，无新增权限或远端二进制。
Pod::Spec.new do |s|
  s.name = 'FunWindow'
  s.version = '1.0.0'
  s.summary = '随身画报窗口分区'
  s.author = 'FunOnline'
  s.homepage = 'https://expo.dev/accounts/jett93/projects/funonline'
  s.license = 'Proprietary'
  s.source = { :path => '.' }
  s.platforms = { :ios => '16.4' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
end

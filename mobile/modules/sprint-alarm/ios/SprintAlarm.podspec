Pod::Spec.new do |s|
  s.name           = 'SprintAlarm'
  s.version        = '1.0.0'
  s.summary        = 'Real alarms and timers for SprintRoom'
  s.description    = 'Rings through silent mode and Focus with AlarmKit on iOS 26 and later.'
  s.license        = 'UNLICENSED'
  s.author         = 'Sulva Technology'
  s.homepage       = 'https://github.com/sulva-technology/sprintroom'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.weak_frameworks = 'AlarmKit'

  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end

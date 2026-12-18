param([string]$OutputPath = 'artifacts/qa-speech.wav')
$ErrorActionPreference = 'Stop'
$voice = New-Object -ComObject SAPI.SpVoice
$token = $null
for ($index=0; $index -lt $voice.GetVoices().Count; $index++) {
    $candidate=$voice.GetVoices().Item($index)
    if ($candidate.GetAttribute('Language') -match '(^|;)419(;|$)') { $token=$candidate; break }
}
if ($null -eq $token) { throw 'Нужен установленный русский голос Windows SAPI или собственная WAV-запись тестовой фразы' }
$voice.Voice=$token
$absolute=[IO.Path]::GetFullPath($OutputPath)
[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($absolute)) > $null
$stream=New-Object -ComObject SAPI.SpFileStream
$stream.Format.Type=22
try {
    $stream.Open($absolute,3,$false)
    $voice.AudioOutputStream=$stream
    [void]$voice.Speak('Купил кофе за триста рублей')
} finally { $stream.Close() }
Write-Output 'Synthetic QA WAV created locally'

param([string]$InputFile,[string]$OutputFile)
$ErrorActionPreference='Stop'
try {
 Add-Type -AssemblyName System.Runtime.WindowsRuntime
 $null=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
 $null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
 $null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
 $asTask=([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
 function AwaitResult($operation,[Type]$type) { $task=$asTask.MakeGenericMethod($type).Invoke($null,@($operation)); $task.GetAwaiter().GetResult() }
 $languages=@([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages)
 if (!$languages.Count) { throw 'Windows未安装OCR语言包。请在Windows语言设置中安装所需语言的文字识别组件后重试。' }
 $language=$languages | Where-Object LanguageTag -like 'zh-Hans*' | Select-Object -First 1
 if (!$language) { $language=$languages | Where-Object LanguageTag -like 'en-*' | Select-Object -First 1 }
 if (!$language) { $language=$languages[0] }
 $engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
 $file=AwaitResult ([Windows.Storage.StorageFile]::GetFileFromPathAsync($InputFile)) ([Windows.Storage.StorageFile])
 $stream=AwaitResult ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
 $decoder=AwaitResult ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
 $bitmap=AwaitResult ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,[Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap])
 $result=AwaitResult ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
 $words=@();$lineNumber=0
 foreach($line in $result.Lines) { foreach($word in $line.Words) { $r=$word.BoundingRect; $words+=@{text=$word.Text;x=$r.X;y=$r.Y;width=$r.Width;height=$r.Height;line=$lineNumber} }; $lineNumber++ }
 @{ok=$true;language=$language.LanguageTag;words=@($words);text=$result.Text} | ConvertTo-Json -Depth 8 -Compress | Set-Content -LiteralPath $OutputFile -Encoding UTF8
 $bitmap.Dispose();$stream.Dispose()
} catch { @{ok=$false;error=$_.Exception.Message} | ConvertTo-Json -Compress | Set-Content -LiteralPath $OutputFile -Encoding UTF8;exit 1 }

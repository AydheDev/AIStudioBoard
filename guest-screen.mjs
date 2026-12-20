// Local privacy gate. Decode only the selected guest image, in memory. Text from
// the desktop is untrusted and is never persisted or passed to a shell.
import {execFile} from 'node:child_process';
import {join} from 'node:path';

const ocr=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new()
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Foundation,ContentType=WindowsRuntime]
$method=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation' + [char]96 + '1' } | Select-Object -First 1
function Wait-Result($op,$type){
 $task=$method.MakeGenericMethod($type).Invoke($null,@($op))
 $task.GetAwaiter().GetResult()
}
$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())
$stream=[IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream([IO.MemoryStream]::new($bytes))
$decoder=Wait-Result ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$null=[Windows.Graphics.Imaging.BitmapTransform,Windows.Foundation,ContentType=WindowsRuntime]
$transform=[Windows.Graphics.Imaging.BitmapTransform]::new()
$transform.ScaledWidth=$decoder.PixelWidth*2
$transform.ScaledHeight=$decoder.PixelHeight*2
$bitmap=Wait-Result ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,[Windows.Graphics.Imaging.BitmapAlphaMode]::Ignore,$transform,[Windows.Graphics.Imaging.ExifOrientationMode]::IgnoreExifOrientation,[Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
$result=Wait-Result ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
@{width=$decoder.PixelWidth;height=$decoder.PixelHeight;lines=@(foreach($line in $result.Lines){
 $rect=@($line.Words)[0].BoundingRect; $rect=@($rect)[0]
 @{text=$line.Text;x=[int](($rect.X+$rect.Width/2)/2);y=[int](($rect.Y+$rect.Height/2)/2)}
})} | ConvertTo-Json -Compress -Depth 4
`;
export function inspect(data,signal){
 return new Promise((resolve,reject)=>{
  const child=execFile(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
   ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(ocr,'utf16le').toString('base64')],
   {windowsHide:true,timeout:10000,signal},(err,out)=>{
    try{if(!err)return resolve(JSON.parse(out))}catch{}
    reject(Error('Local Windows OCR unavailable. Guest observation paused.'));
   });
  child.stdin.on('error',()=>{});child.stdin.end(data);
 });
}
export function classify({lines}){
 const text=lines.map(l=>l.text).join(' ');
 const challenge=/captcha|verification code|security code|incorrect password|invalid password|authentication failed|two.step|account recovery|verify your|one.time|authenticator|user account control|reset your password/i.test(text);
 const login=/rockstar/i.test(text)&&/password/i.test(text)&&/sign in/i.test(text);
 const sensitive=challenge||login||/awaiting sign.in|welcome back|email . username|sign in with google|password|passcode|@[\w.-]+\.\w+|enter.*code|qr code|sign in to your account/i.test(text);
 return {sensitive,login:login&&!challenge,challenge};
}

using StudioDesktop;
using System.Security.Cryptography;
using System.Text;
static void Check(bool ok,string what){
    if(!ok)throw new Exception(what);
    Console.WriteLine("Passed - "+what);
}
static bool Rejects(Action fn){
    try{fn();return false;}catch(ArgumentException){return true;}catch(CryptographicException){return true;}
}
var first=Pairing.Create("local-a","First PC");
var second=Pairing.Create("local-b","Second PC"," "+first.Code()+" ");
Check(first.secret==second.secret&&first.Code()==second.Code(),"two device records can use the same pairing code");
Check(first.secret!=Pairing.Create("local-a","New group").secret,"independent groups receive distinct random keys");
Check(Rejects(()=>Pairing.Create("local-b","Second PC",first.Code()[..^1]+"x")),"incorrect checksum rejected");
Check(Rejects(()=>Pairing.Create("local-b","Second PC","")),"empty code rejected");
var blob=first.Protect();
Check(!Encoding.UTF8.GetString(blob).Contains(first.secret)&&first==Pairing.Restore(blob),"Windows account protection round trip");
blob[^1]^=1;
Check(Rejects(()=>Pairing.Restore(blob)),"corrupted protected data rejected");
using var signer=ECDsa.Create(ECCurve.NamedCurves.nistP256);
var key=Convert.ToBase64String(signer.ExportSubjectPublicKeyInfo());
var bytes=Encoding.UTF8.GetBytes("example release");
var hash=Convert.ToHexString(SHA256.HashData(bytes));
var sig=signer.SignData(Encoding.UTF8.GetBytes("Studio Board Windows x64\n0.5.1.0\n"+hash),HashAlgorithmName.SHA256);
var r=new AutoUpdate.Release("0.5.1.0",hash,Convert.ToBase64String(sig));
Check(AutoUpdate.Valid(r,new MemoryStream(bytes),key),"signed updater accepts original package");
Check(!AutoUpdate.Valid(r,new MemoryStream(bytes)),"release signed with a different key rejected");
Check(!AutoUpdate.Valid(r with{ Version="9.9.9.0" },new MemoryStream(bytes),key),"tampered version rejected");
bytes[0]^=1;
Check(!AutoUpdate.Valid(r,new MemoryStream(bytes),key),"corrupted package rejected");

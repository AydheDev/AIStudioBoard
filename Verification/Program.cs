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

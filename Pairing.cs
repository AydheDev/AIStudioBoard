using System.Security.Cryptography;
using System.Text.Json;

namespace StudioDesktop;

internal sealed record Pairing(string folder,string name,string secret)
{
    internal string Code()
    {
        var checksum=Convert.ToHexString(SHA256.HashData(Convert.FromHexString(secret)))[..8].ToLowerInvariant();
        return "SB3-"+secret+"-"+checksum;
    }

    internal static Pairing Create(string folder,string name,string? code=null)
    {
        name=name.Trim();
        if(name.Length is <1 or >36||name.Any(char.IsControl))throw new ArgumentException("Enter a device name up to 36 characters.");
        if(code is null)return new Pairing(folder,name,Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant());
        var input=code.Trim();
        var parts=input.Split('-');
        if(parts.Length==3&&parts[1].Length==64&&parts[1].All(Uri.IsHexDigit)){
            var p=new Pairing(folder,name,parts[1].ToLowerInvariant());
            if(p.Code()==input)return p;
        }
        throw new ArgumentException("The pairing code was not recognised. Copy the entire code from the first PC.");
    }

    internal byte[] Protect()=>ProtectedData.Protect(JsonSerializer.SerializeToUtf8Bytes(this),null,DataProtectionScope.CurrentUser);

    internal static Pairing Restore(byte[] data)
    {
        var json=ProtectedData.Unprotect(data,null,DataProtectionScope.CurrentUser);
        var p=JsonSerializer.Deserialize<Pairing>(json)??throw new IOException();
        return Create(p.folder,p.name,p.Code());
    }
}

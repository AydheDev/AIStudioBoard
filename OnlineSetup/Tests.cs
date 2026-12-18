using System;
using System.IO;

internal static class Tests {
    static void Reject(Action action){
        try{action();}catch(InvalidDataException){return;}
        throw new Exception("Accepted invalid installer");
    }
    static void Main(string[] args){
        var manifest=File.ReadAllText(args[0]);
        string hash;
        var version=Setup.Authenticate(manifest,out hash);
        string ignored;
        Reject(()=>Setup.Authenticate(manifest.Replace(version.ToString(),"99.99.99.0"),out ignored));
        Reject(()=>Setup.Authenticate(manifest.Replace(hash,new string('0',64)),out ignored));
        Reject(()=>Setup.Authenticate(manifest+"\nextra",out ignored));
        if(Setup.Allowed(new Uri("http://github.com")) || Setup.Allowed(new Uri("https://github.com.invalid"))
           || !Setup.Allowed(new Uri("https://release-assets.githubusercontent.com")))throw new Exception("Redirect error");
        using(var file=File.OpenRead(args[1]))Setup.Validate(file,version,hash);
        using(var file=File.OpenRead(args[0]))Reject(()=>Setup.Validate(file,version,hash));
        using(var file=File.OpenRead(args[1]))Reject(()=>Setup.Validate(file,new Version(99,0,0,0),hash));
        Console.WriteLine("Verified installer and rejected invalid signatures, versions, content and redirects.");
    }
}

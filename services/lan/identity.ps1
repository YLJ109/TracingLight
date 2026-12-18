# The private issuer is never installed as a Windows or Android system trust anchor.
function Get-TracingLightLanIdentity([string]$Bind,[switch]$Mobile) {
    if ($Bind -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)' -or
        ([ipaddress]::Parse($Bind)).ToString() -ne $Bind) { throw 'Specify a private IPv4 address.' }
    $folder = Join-Path $env:LOCALAPPDATA 'TracingLight/Lan'
    if (!(Test-Path -LiteralPath $folder)) {
        New-Item -ItemType Directory -Path $folder -Force | Out-Null
    }
    if ((Get-Item -LiteralPath $folder -Force).LinkType) { throw 'Unexpected LAN key directory link.' }
    $acl = [IO.FileSystemAclExtensions]::GetAccessControl([IO.DirectoryInfo]$folder,[Security.AccessControl.AccessControlSections]::Access)
    $acl.SetAccessRuleProtection($true,$false)
    $acl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
        [Security.Principal.WindowsIdentity]::GetCurrent().User,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
    [IO.FileSystemAclExtensions]::SetAccessControl([IO.DirectoryInfo]$folder,$acl)
    $caPath = Join-Path $folder 'issuer.crt'
    $protectedPath = Join-Path $folder 'issuer.protected'
    $name=if ($Mobile) { "mobile-$Bind" } else { $Bind }
    $certPath = Join-Path $folder "$name.crt"
    $keyPath = Join-Path $folder "$name.key"
    foreach ($p in @($caPath,$protectedPath,$certPath,$keyPath)) {
        if ((Test-Path -LiteralPath $p) -and (Get-Item -LiteralPath $p -Force).LinkType) { throw 'Unexpected LAN file link.' }
    }
    $now = [DateTimeOffset]::UtcNow
    $hash = [Security.Cryptography.HashAlgorithmName]::SHA256
    $padding = [Security.Cryptography.RSASignaturePadding]::Pkcs1
    $issuer = $null
    $rsa = $null
    $leaf = $null
    $signed = $null
    try {
        if (Test-Path -LiteralPath $protectedPath) {
            $pfx = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($protectedPath),$null,'CurrentUser')
            $issuer = [Security.Cryptography.X509Certificates.X509Certificate2]::new($pfx,[string]::Empty,'EphemeralKeySet')
        } else {
            if (Test-Path -LiteralPath $caPath) { throw 'Restore the original protected issuer. Automatic replacement is disabled.' }
            $rsa = [Security.Cryptography.RSA]::Create(3072)
            $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=TracingLight Local Service CA',$rsa,$hash,$padding)
            $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true,$true,0,$true))
            $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new('KeyCertSign, CrlSign',$true))
            $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($request.PublicKey,$false))
            $issuer = $request.CreateSelfSigned($now.AddHours(-1),$now.AddYears(10))
            $pfx = $issuer.Export('Pfx',[string]::Empty)
            [IO.File]::WriteAllBytes($protectedPath,[Security.Cryptography.ProtectedData]::Protect($pfx,$null,'CurrentUser'))
        }
        if (!(Test-Path -LiteralPath $caPath)) { [IO.File]::WriteAllText($caPath,$issuer.ExportCertificatePem()) }
        if ([IO.File]::ReadAllText($caPath).Trim() -ne $issuer.ExportCertificatePem().Trim()) { throw 'LAN issuer mismatch.' }
        $renew=$true
        if ((Test-Path -LiteralPath $certPath) -and (Test-Path -LiteralPath $keyPath)) {
            $existing=[Security.Cryptography.X509Certificates.X509Certificate2]::CreateFromPemFile($certPath,$keyPath)
            try { $renew=$existing.NotAfter.ToUniversalTime() -lt $now.AddDays(30).UtcDateTime }
            finally { $existing.Dispose() }
        }
        if ($renew) {
            $leaf=[Security.Cryptography.RSA]::Create(2048)
            $request=[Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=TracingLight LAN',$leaf,$hash,$padding)
            $san=[Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
            $san.AddIpAddress([ipaddress]::Parse($Bind))
            # The Android TCP relay passes TLS through unchanged, using a stable app-local origin.
            if ($Mobile) { $san.AddIpAddress([ipaddress]::Loopback) }
            $request.CertificateExtensions.Add($san.Build())
            $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))
            $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new('DigitalSignature, KeyEncipherment',$true))
            $purposes=[Security.Cryptography.OidCollection]::new()
            [void]$purposes.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
            $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($purposes,$false))
            $signed=$request.Create($issuer,$now.AddMinutes(-30),$now.AddDays(360),[Security.Cryptography.RandomNumberGenerator]::GetBytes(16))
            [IO.File]::WriteAllText($keyPath,$leaf.ExportPkcs8PrivateKeyPem())
            [IO.File]::WriteAllText($certPath,$signed.ExportCertificatePem())
        }
        [pscustomobject]@{ Directory=$folder; CA=$caPath; Certificate=$certPath; Key=$keyPath }
    } finally {
        foreach ($resource in @($signed,$leaf,$issuer,$rsa)) { if ($resource) { $resource.Dispose() } }
        if ($pfx) { [Array]::Clear($pfx,0,$pfx.Length) }
    }
}

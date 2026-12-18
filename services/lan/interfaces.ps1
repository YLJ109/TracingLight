# Read live physical adapters, including a Wi-Fi gateway acting as the phone hotspot.
$ErrorActionPreference='Stop'
$physical=@(Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | ForEach-Object ifIndex)
$addresses=foreach ($network in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($network.OperationalStatus -ne 'Up' -or $network.NetworkInterfaceType -notin 'Ethernet','Wireless80211') { continue }
    $ip=$network.GetIPProperties()
    if ($ip.GetIPv4Properties().Index -notin $physical) { continue }
    foreach ($address in $ip.UnicastAddresses) {
        if ($address.Address.AddressFamily -ne 'InterNetwork') { continue }
        [pscustomobject]@{
            address=$address.Address.IPAddressToString
            prefix=$address.PrefixLength
            hotspot=if ($network.NetworkInterfaceType -eq 'Wireless80211') {
                $ip.GatewayAddresses.Address | Where-Object AddressFamily -eq 'InterNetwork' | Select-Object -First 1 -ExpandProperty IPAddressToString
            } else { $null }
        }
    }
}
ConvertTo-Json -InputObject @($addresses) -Compress

"""Refresh the local cloud network index from public provider feeds."""
import ipaddress
import json
import re
from pathlib import Path
from urllib.request import urlopen


def download(url):
    with urlopen(url, timeout=60) as response:
        return response.read().decode()


def ranges():
    aws = json.loads(download("https://ip-ranges.amazonaws.com/ip-ranges.json"))
    yield from (row["ip_prefix"] for row in aws["prefixes"])
    yield from (row["ipv6_prefix"] for row in aws["ipv6_prefixes"])
    google = json.loads(download("https://www.gstatic.com/ipranges/cloud.json"))
    yield from (row.get("ipv4Prefix") or row["ipv6Prefix"] for row in google["prefixes"])
    page = download("https://www.microsoft.com/en-us/download/confirmation.aspx?id=56519")
    url = re.search(r'https://download.microsoft.com/download/[\w/-]+/ServiceTags_Public_\d+\.json', page)
    azure = json.loads(download(url.group()))
    cloud = next(row for row in azure["values"] if row["name"] == "AzureCloud")
    yield from cloud["properties"]["addressPrefixes"]


def index(prefixes):
    networks = [ipaddress.ip_network(prefix) for prefix in prefixes]
    result = {}
    for version in (4, 6):
        blocks = ipaddress.collapse_addresses(n for n in networks if n.version == version)
        # Fixed-width hex preserves numeric ordering for binary search.
        result[str(version)] = [
            [n.network_address.packed.hex(), n.broadcast_address.packed.hex()]
            for n in blocks
        ]
    return result


if __name__ == "__main__":
    target = Path("apps/web/lib/utils/cloud-ranges.gen.json")
    blocks = index(ranges())
    # Keep one interval per line for review, in the repository's JSON format.
    sections = []
    for version, rows in blocks.items():
        if len(rows) < 1000:
            raise ValueError("Incomplete cloud range snapshot")
        body = ",\n    ".join(json.dumps(row) for row in rows)
        sections.append(f'  "{version}": [\n    {body}\n  ]')
    target.write_text("{\n" + ",\n".join(sections) + "\n}\n")

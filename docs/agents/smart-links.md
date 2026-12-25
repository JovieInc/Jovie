## Smart links

Link creation returns `/l/{code}` short links from the links service; canaries assert `/l/{code}` on staging before prod.

`POST /api/links` returns `shortUrl` as the durable `/l/{code}` link, except when a claimed release page serves that exact recording: then `shortUrl` and `pageUrl` are that verified page. Canonical reuse never returns a page the signed-out reader would 404, redirect, or serve as another edition (JOV-16989). Parity checks assert the recording and outbound destination on the returned URL, not HTTP status alone.

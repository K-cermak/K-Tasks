# Security policy

## Supported versions

Only the latest release of K-Tasks gets security fixes. Update to it before reporting, if you can.

## Reporting a vulnerability

Please do not report security problems in public issues, discussions or pull requests.

Report them privately in one of these ways:

- On GitHub, under **Security → Report a vulnerability** in this repository: https://github.com/K-cermak/K-Tasks/security/advisories/new
- By e-mail to info@karlosoft.com

Describe the problem, the affected version, and the steps to reproduce it. A proof of concept helps, but please test only on an instance you run yourself, and do not access or change other people's data.

You will get a reply within a few days. Once the problem is confirmed, a fix is released as soon as possible and the report is published as a GitHub security advisory, crediting you if you wish.

## Scope

In scope: the K-Tasks server, the web app and the Docker image published from this repository.

Out of scope: problems in an instance's own setup (reverse proxy, TLS, weak passwords of its users), denial of service through sheer volume of requests, and problems that need access to the server or its data directory. K-Tasks is a personal project maintained in spare time and largely written with an AI assistant (see the README); it comes without any warranty.

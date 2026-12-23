# Willow

**The fastest school proxy that actually works.**

Willow is a modern, Scramjet-based web proxy designed for speed, reliability, and accessibility.

It routes traffic through Cloudflare WARP, blocks advertisements and trackers before they can slow things down, and combines modern proxy technologies into one easy-to-use experience.

Willow is completely self-hostable. Whether you want to run your own instance, create a mirror, customize the interface, or contribute improvements, everything you need is available right here.

No sketchy public proxy that's down half the time. No bloated fork that hasn't been updated since 2023. Just a clean, fast proxy that you control.

---

## Why Willow?

Most proxies struggle with modern websites, especially those with heavy advertising, trackers, and complicated scripts.

Willow aims to solve these problems through a combination of modern proxy technologies.

### Cloudflare WARP

Willow supports routing traffic through Cloudflare WARP.

Instead of websites seeing your normal public IP address, supported traffic exits through the WARP connection.

This can help with some IP-based access restrictions, although it does not guarantee that websites won't present CAPTCHA challenges or block access.

### Built-in Ad Blocker

Advertisements and trackers can create unnecessary network requests and slow down websites.

Willow includes a built-in ad blocker that blocks supported advertising and tracking requests before they are processed by the proxy.

Less unnecessary traffic means a cleaner browsing experience.

### Modern Proxy Stack

Unlike older projects that rely entirely on outdated proxy engines, Willow uses:

- **Scramjet** as its primary proxy engine.
- **Ultraviolet** as a fallback engine.
- **Wisp** for transport communication.
- **BareMux and supported transports** for transport selection.

Willow is designed to stay maintainable and keep up with modern web technologies.

---

## Features

| Feature | Description |
| :--- | :--- |
| Scramjet | Modern primary proxy engine. |
| Ultraviolet | Alternative proxy engine. |
| Cloudflare WARP | Optional WARP-based traffic routing. |
| Ad Blocking | Blocks supported advertisements and trackers. |
| Search | Search the web directly from the homepage. |
| URL Navigation | Paste a URL and navigate directly. |
| Favorites | Save frequently visited websites. |
| History | Quickly revisit previously accessed websites. |
| Christmas Theme | Seasonal interface theme enabled by default. |
| IP Status | Displays connectivity information for Google and YouTube. |
| Transport Selection | Choose available transports through the interface. |
| Self Hosting | Run your own independent Willow instance. |

---

## Quick Start

### Requirements

Before running Willow, make sure you have:

- Python 3 installed.
- Git installed (if cloning the repository).
- An internet connection for the initial installation.
- A supported operating system and environment.

### Installation

Clone the repository:

```bash
git clone https://github.com/vihaanbandari/willowv2-recoverd-12-21-26
```

Enter the project directory:

```bash
cd Willow
```

Start Willow:

```bash
python3 start.py
```

On the first run, the startup script automatically installs missing dependencies, including WARP components when required.

### Startup Menu

After installation, you'll see the following menu:

| Option | Description |
| :--- | :--- |
| **1. Start with WARP** | Starts Willow with Cloudflare WARP routing. |
| **2. Start direct** | Starts Willow without WARP routing. |
| **3. Status** | Displays running services and IP information. |
| **4. Stop everything** | Stops the server and tunnel. |
| **5. Reinstall packages** | Attempts to repair a broken installation. |

You can also start Willow directly without opening the interactive menu.

**Start with WARP:**

```bash
python3 start.py warp
```

**Start without WARP:**

```bash
python3 start.py direct
```

---

## Using Willow

Once Willow has started:

1. Open the URL printed in your terminal.
2. Wait for the homepage to load.
3. Search for a website or paste a URL.
4. Start browsing.

### Reset Proxy

If a website gets stuck or renders incorrectly, use the **Reset proxy** button at the bottom of the homepage.

### Connection Status

Willow includes a status indicator that checks whether Google and YouTube are reachable through your current setup.

If the indicator turns red, try restarting Willow with WARP enabled.

---

## Self Hosting

One of Willow's main goals is making self-hosting accessible.

You don't have to depend on the official Willow deployment to use the project.

Anyone can download the source code, install the dependencies, and run their own instance.

### Supported Hosting Environments

Willow's startup script supports public port exposure in environments such as:

- GitHub Codespaces
- Google Cloud Run
- Google Cloud Shell
- Replit
- Other compatible hosting environments

When running in a supported hosted environment, `start.py` makes the server port publicly accessible and prints the generated URL.

**Important security information:**

Public deployments do not include authentication by default.

Anyone who obtains your public URL may be able to access your instance. Their traffic may pass through your hosting environment.

If you deploy Willow publicly:

- Only share your URL with people you trust.
- Monitor your hosting resources and bandwidth.
- Stop the instance when it is not needed.
- Follow your hosting provider's acceptable-use policies.
- Follow Cloudflare's applicable terms and policies.

You are responsible for your own deployment.

---

## Community Mirrors

Willow is designed to be independently hosted.

If the official Willow website becomes unavailable, users can use independently maintained community instances.

Community members can:

- Host their own Willow instance.
- Create independent mirrors.
- Maintain alternative deployments.
- Contribute improvements to the original repository.
- Maintain their own modified versions.

Community mirrors are independently operated and are not necessarily affiliated with the original Willow project.

Always verify that you trust the operator of a mirror before using it.

---

## Customization and Forking

Willow is open source.

You are welcome to:

- Modify the interface.
- Add new features.
- Improve performance.
- Fix bugs.
- Change themes.
- Add supported transports.
- Create your own version.
- Host your own modified instance.

If you distribute a modified version, you must comply with the applicable license requirements.

### Attribution Requirements

Please give credit to the original Willow project.

When creating a fork or distributing a modified version:

1. Preserve the original Willow copyright and license notices.
2. Clearly identify your project as a fork or modified version.
3. Do not claim that you originally created Willow.
4. Document significant modifications.
5. Preserve third-party copyright and license notices.

Please don't remove the original project's attribution.

See the [LICENSE](LICENSE) file for the applicable licensing terms.

---

## Troubleshooting

| Problem | Solution |
| :--- | :--- |
| Red status indicator | Restart Willow using Option 1. |
| Websites getting stuck | Use Reset proxy at the bottom of the homepage. |
| Old design still showing | Press `Ctrl + Shift + R`. |
| Willow won't start | Try Option 5 to reinstall packages. |
| WARP isn't connecting | Stop everything and restart with WARP enabled. |
| Installation problems | Check your Python installation and dependencies. |

---

## Credits

Willow builds upon the work of several open-source developers and projects.

A huge thank-you to everyone maintaining these projects.

| Project | Repository |
| :--- | :--- |
| Scramjet | [MercuryWorkshop/scramjet](https://github.com/MercuryWorkshop/scramjet) |
| Ultraviolet | [TitaniumNetwork/Ultraviolet](https://github.com/titaniumnetwork-dev/Ultraviolet) |
| Wisp | [MercuryWorkshop/wisp-server-node](https://github.com/MercuryWorkshop/wisp-server-node) |
| BareMux | [MercuryWorkshop/bare-mux](https://github.com/MercuryWorkshop/bare-mux) |
| Epoxy | [MercuryWorkshop/epoxy-transport](https://github.com/MercuryWorkshop/epoxy-transport) |
| libcurl Transport | [MercuryWorkshop/libcurl-transport](https://github.com/MercuryWorkshop/libcurl-transport) |
| wireproxy | [windtf/wireproxy](https://github.com/windtf/wireproxy) |
| wgcf | [ViRb3/wgcf](https://github.com/ViRb3/wgcf) |

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for additional licensing information.

---

## License

Willow's original code is intended to be distributed under the **GNU Affero General Public License v3.0 (AGPL-3.0)**.

The license allows users to:

- Run their own instances.
- Modify the source code.
- Create forks.
- Distribute modified versions.
- Host modified versions as network services.

Modified network-hosted versions must comply with the AGPL's corresponding-source requirements.

Third-party components remain subject to their respective licenses.

See [LICENSE](LICENSE) for the complete license text.

---

## A Note From the Developer

Willow was created to provide a fast, accessible, and self-hostable proxy that people can actually maintain themselves.

The goal isn't to make everyone depend on one website.

If the official instance goes down, someone else should be able to host another one.

If something can be improved, people should be able to improve it.

If you want to build something on top of Willow, you're welcome to do so while respecting the original project and its contributors.

**Thanks for using Willow.**

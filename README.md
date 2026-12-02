# Keepa (prix Amazon)

Amazon price tracking for Gladys Assistant with [Keepa](https://keepa.com): one device per product (current price, lowest price ever, 90-day average), scene triggers on price drops, target prices, all-time lows and restocks, scene actions and a dashboard widget.

_Suivi des prix Amazon avec Keepa : alertes de baisse de prix, de prix cible et de prix le plus bas._

A paid [Keepa API](https://keepa.com/#!api) key is needed (cloud service).

An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`, latest), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> Status: in development. Follow the progress in the [issues](https://github.com/prohand/gladys-keepa-prix-amazon/issues).

## Install

From Gladys: **Integrations** → external integrations store → **Keepa (prix Amazon)** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-keepa-prix-amazon · Open in a codespace: https://codespaces.new/prohand/gladys-keepa-prix-amazon

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-keepa-prix-amazon:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)

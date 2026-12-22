# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.1.0] - 2026-12-02

### Added

- First version of the Keepa (prix Amazon) integration, created from the Gladys JavaScript template.
- Amazon price tracking through the Keepa API: one device per tracked product (ASIN or product link) with its current price, lowest price ever and 90-day average, on 11 Amazon marketplaces, read in one request at a configurable interval.
- Optional target price per product, choice of the tracked price (new, Amazon, buy box, used) and price drop threshold.
- Scene triggers: price drop, target price reached, all-time low price, back in stock.
- Scene actions: refresh the prices, get the last prices of a product.
- Dashboard widget "Amazon prices": tracked products with badges, Keepa token balance and a refresh button.
- "Test the Keepa connection" button in the configuration, and a connection status explaining a refused key, an inactive subscription or exhausted tokens.
- Prices saved in `/data`, so a restart neither repeats an alert nor spends tokens.
- Documentation in English, French, German and Spanish, and a cover image.

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version (0.16.1).

### Removed

- The template's demo devices, Open-Meteo example driver, demo scene trigger, scene action and widget.

[Unreleased]: https://github.com/prohand/gladys-keepa-prix-amazon/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/prohand/gladys-keepa-prix-amazon/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-keepa-prix-amazon/releases/tag/v1.1.0

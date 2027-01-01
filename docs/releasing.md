# Releasing the app

```sh
cd apps/desktop
npm version patch       # or minor: runs the checks and tests, and writes the new number
V=v$(node -p 'require("./package.json").version')
git commit -am "Release $V" && git tag -a "$V" -m "$V" && git push --follow-tags
```

GitHub builds the tag on all three systems, signs it, has Apple check the one for Mac, and publishes them together (`.github/workflows/release.yml`). The server offers it within five minutes, every installed app within four hours. The first line of the release notes is what people read in the banner.

It needs these secrets, in an environment called `release` in the settings of the repository. They are never in the code.

| Secret | What it is |
|---|---|
| `MAC_CERTIFICATE` | A "Developer ID Application" certificate as .p12, in base64 |
| `MAC_CERTIFICATE_PASSWORD` | Its password |
| `APPLE_API_KEY` | The text of the .p8 file |
| `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` | Which key it is, and whose |
| `WINDOWS_CERTIFICATE`, `WINDOWS_CERTIFICATE_PASSWORD` | A .pfx in base64, if there is one. Without it Windows warns before installing |

`site` in `apps/desktop/package.json` has to be the address of the server. A release is refused while it is empty.

## On your own computer

`npm run package` in `apps/desktop` builds what people download for the system it runs on, in `release/share`. `desktop/package.ts` says how it is signed.

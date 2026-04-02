# Contributing to Shears

Thanks for your interest in contributing! Shears is a simple, dependency-free Chrome extension and we'd like to keep it that way.

## Getting Started

1. Fork and clone the repo
2. Load the extension in Chrome:
   - Go to `chrome://extensions/`
   - Enable **Developer mode**
   - Click **Load unpacked** and select your cloned `shears` folder
3. Make your changes -- the extension reloads automatically when you update files (click the refresh icon on the extensions page if needed)

## Guidelines

- **No build tools or external dependencies.** This is vanilla JS/CSS/HTML and should stay that way.
- **Keep it focused.** Shears clips video segments. Features should serve that core purpose.
- **Test on real sites.** Try your changes on YouTube, Vimeo, and any site with `<video>` elements.
- **Match the existing style.** Dark UI, monospace fonts, concise code.

## Reporting Bugs

Open an issue with:
- What you expected vs. what happened
- The URL of the page (or a description of the video setup)
- Browser version
- Console errors (right-click the extension icon > Inspect popup, or F12 on the page)

## Suggesting Features

Open an issue describing the use case. Explain *why* before *what* -- understanding the workflow helps us find the right solution.

## Pull Requests

1. Keep PRs small and focused on a single change
2. Describe what the PR does and why
3. Test manually before submitting -- there's no automated test suite (yet)

## Code of Conduct

Be respectful. This is a small project and contributors are volunteering their time. Harassment, trolling, or unconstructive criticism won't be tolerated.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).

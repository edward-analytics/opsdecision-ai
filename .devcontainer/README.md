# One-click GitHub Codespaces setup

When this repository is opened in GitHub Codespaces, the development container automatically:

1. Uses Node.js 20.
2. Runs `npm install` after the container is created.
3. Creates `.env` from `.env.example` if it does not exist.
4. Starts the application on port 3000.
5. Forwards port 3000 and opens the browser.

Gemini is optional. To enable it, add your API key to `.env` in the Codespace terminal/editor. Never commit `.env`.

If the app does not open automatically, run `npm start` and open port 3000 from the Ports tab.

const path = require('path');

// DATA_DIR lets the SQLite file and uploads live outside the deployed code —
// on Azure App Service this points at /home/data (Azure Files, survives
// restarts and redeploys; the rest of the container filesystem doesn't).
// Unset in local dev → defaults to the project root, same as before.
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', '..');

module.exports = { DATA_DIR };

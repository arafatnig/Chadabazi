// Vercel serverless entry point.
// Makes the existing Express app in ../server.js runnable on Vercel without
// changing its behaviour. The same app is still started normally by
// `node server.js` (see the require.main guard in server.js).
//
// Note: Vercel caps serverless request bodies at ~4.5 MB, so on Vercel this
// deployment only accepts evidence files smaller than that. For the full
// 25 MB limit, host this service on Render/Railway/Fly (see DEPLOY.md).
module.exports = require('../server');

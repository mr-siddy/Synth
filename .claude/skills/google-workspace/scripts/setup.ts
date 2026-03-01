/**
 * Interactive OAuth setup for Google Workspace integration.
 * Opens browser for consent, captures refresh token, saves to .env.
 *
 * Usage: npx tsx .claude/skills/google-workspace/scripts/setup.ts
 */
import fs from 'fs';
import http from 'http';
import path from 'path';
import { google } from 'googleapis';

const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.modify',
];

const PORT = 3847;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;

async function main(): Promise<void> {
  const envFile = path.join(process.cwd(), '.env');
  let clientId = '';
  let clientSecret = '';

  if (fs.existsSync(envFile)) {
    const content = fs.readFileSync(envFile, 'utf-8');
    for (const line of content.split('\n')) {
      if (line.startsWith('GOOGLE_CLIENT_ID=')) clientId = line.split('=').slice(1).join('=').trim();
      if (line.startsWith('GOOGLE_CLIENT_SECRET=')) clientSecret = line.split('=').slice(1).join('=').trim();
    }
  }

  if (!clientId || !clientSecret) {
    console.error('Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET in .env');
    console.error('Add them first, then re-run this script.');
    process.exit(1);
  }

  const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, REDIRECT_URI);

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    prompt: 'consent',
  });

  console.log('\nOpening browser for Google OAuth...');
  console.log('If the browser does not open, visit this URL:\n');
  console.log(authUrl + '\n');

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url!, `http://localhost:${PORT}`);
    if (url.pathname !== '/callback') {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const code = url.searchParams.get('code');
    if (!code) {
      res.writeHead(400);
      res.end('Missing authorization code');
      return;
    }

    try {
      const { tokens } = await oauth2Client.getToken(code);
      const refreshToken = tokens.refresh_token;

      if (!refreshToken) {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<h1>Error</h1><p>No refresh token received. Try revoking app access in Google Account settings and re-run.</p>');
        console.error('No refresh token received. Revoke access and retry.');
        server.close();
        process.exit(1);
      }

      let envContent = '';
      if (fs.existsSync(envFile)) {
        envContent = fs.readFileSync(envFile, 'utf-8');
      }

      if (envContent.includes('GOOGLE_REFRESH_TOKEN=')) {
        envContent = envContent.replace(
          /GOOGLE_REFRESH_TOKEN=.*/,
          `GOOGLE_REFRESH_TOKEN=${refreshToken}`,
        );
      } else {
        envContent += `\nGOOGLE_REFRESH_TOKEN=${refreshToken}\n`;
      }
      fs.writeFileSync(envFile, envContent);

      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<h1>Success!</h1><p>Google Workspace authorized. You can close this tab.</p>');

      console.log('\n✓ OAuth successful! Refresh token saved to .env');
      console.log('  GOOGLE_REFRESH_TOKEN has been added/updated.\n');

      server.close();
      process.exit(0);
    } catch (err: any) {
      res.writeHead(500, { 'Content-Type': 'text/html' });
      res.end(`<h1>Error</h1><p>${err.message}</p>`);
      console.error('OAuth error:', err.message);
      server.close();
      process.exit(1);
    }
  });

  server.listen(PORT, async () => {
    try {
      const { default: open } = await import('open');
      await open(authUrl);
    } catch {
      console.log('Could not open browser automatically. Please visit the URL above.');
    }
  });
}

main().catch((err) => {
  console.error('Setup failed:', err.message);
  process.exit(1);
});

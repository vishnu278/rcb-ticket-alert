# Railway Deploy

This project can run as a long-lived Railway service and send Telegram alerts to your phone when the RCB ticket page changes.

## 1. Push this folder to GitHub

Create a new GitHub repository and push the contents of this folder.

## 2. Create a Railway project

In Railway:

1. Click `New Project`
2. Choose `Deploy from GitHub repo`
3. Select your new repository

Railway should detect Node.js automatically and run `npm start`.

## 3. Add environment variables

Set these in Railway for the service:

- `TELEGRAM_BOT_TOKEN` = your Telegram bot token from BotFather
- `TELEGRAM_CHAT_ID` = your Telegram chat id
- `POLL_INTERVAL_SECONDS` = `3`
- `WATCH_KEYWORDS` = `buy now,tickets available`
- `DESKTOP_ALERT` = `false`
- `OPEN_ON_ALERT` = `false`
- `SOUND_ON_ALERT` = `false`

Optional:

- `WATCH_URL` = `https://shop.royalchallengers.com/ticket`

## 4. Watch the logs

Open the Railway deployment logs to confirm you see lines like:

- `Telegram mobile alerts enabled`
- `Desktop alerts disabled`
- `Baseline captured`

Once those appear, the service is live and your laptop can stay closed.

# HR Voice Assistant Scheduler

This project is a starter implementation for an HR interview scheduling system with a voice assistant flow.

## Tech Stack
- React + Vite
- Node.js + Express
- SQL Server

## Project Structure
- `client/` - React frontend
- `server/` - Express API
- `database/` - SQL schema
- `APPLICATION_FLOWS.md` - End-to-end user workflows and API overview

## Quick Start

### 1. Install dependencies

```bash
cd client && npm install
cd ../server && npm install
```

### 2. Set up SQL Server
Create a database named `HRVoiceAssistant` and run the SQL script from `database/schema.sql`.

### 3. Configure environment
Copy `server/.env.example` to `server/.env` and update values.

For Gmail, enable 2-Step Verification on the Google account, create an App Password, and use that 16-character password for `SMTP_PASSWORD` (not the normal account password). Set `SMTP_USER` to the full Gmail address, then restart the API server. If SMTP authentication fails, the interview is still saved and the app reports that the email notification was not sent.

### 4. Start the app

```bash
cd server && npm start
cd client && npm run dev
```

## Features
- Candidate management
- Interview assignment and scheduling
- Email notifications to candidates and interviewers
- Meeting date, time, duration, and link management
- Voice assistant transcript capture
- Dashboard overview
- SQL Server persistence

## Notes
This is a starter foundation and can be extended for real telephony, Twilio, AI voice, and recruiter authentication.

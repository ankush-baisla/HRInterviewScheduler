# HR Voice Scheduler - Application Flows

This document describes the current user journeys and the API/database work behind them.

## 1. Application entry and authentication

1. The client checks `sessionStorage` for the `hrVoiceUser` record.
2. If a user is present, the dashboard opens and loads interview data, then candidate data. The interview load also applies any due past-interview status updates.
3. If no user is present, the sign-in screen is shown.
4. A successful sign-in stores the returned user in `sessionStorage`. Newly registered accounts are assigned the `HR` role.
5. Sign out removes the stored user and returns to sign-in.

Other authentication flows:

- **Create account:** enter a name, work email, and password of at least eight characters. The account is created with the HR role and the user enters the dashboard.
- **Forgot password:** enter a work email. If an account exists and SMTP is configured, a reset link is emailed. The response does not reveal whether the account exists.
- **Reset password:** open the emailed link and choose a password of at least eight characters. Reset links expire after 30 minutes and can only be used once.

## 2. Dashboard navigation

The sidebar contains these sections:

| Section | Purpose |
| --- | --- |
| Overview | Candidate and interview summaries and charts |
| Add Candidate | Create or edit candidate details and upload a resume |
| Voice Assistant | Run the browser-based scripted voice flow or start an optional phone call |
| Interviews | Schedule interviews and view current/upcoming assignments |
| Past Interviews | Review past interviews and edit status and remarks |
| Candidate List | Search, edit, delete, or select candidates |
| Resumes | Search candidates and open their stored resume files |

When Overview is opened, the client refreshes interviews first and candidates second so candidate statuses reflect completed interviews.

## 3. Overview

The Overview shows:

- Total candidate records.
- Candidate counts by status, including past interview outcomes.
- The number of distinct candidates with a confirmed or scheduled interview today or later.
- Candidate records created by month for the last six months.
- Candidate experience distribution.

Chart interactions:

- Candidate status groups filter the Candidate List. The past-interview outcome group opens Past Interviews.
- Candidate activity points filter candidates by month.
- Experience bars filter candidates by experience range.
- The Scheduled Interviews card opens the Interviews section.

## 4. Candidate management

### Add a candidate

1. Open **Add Candidate**.
2. Enter first name, last name, and phone (required). Email, designation, experience, qualification, and address are optional.
3. Optionally upload a PDF, DOCX, or TXT resume up to 5 MB.
4. The server extracts available details and returns them to the form. HR reviews or corrects the values.
5. Save creates the candidate with the initial status **New**.

### Edit a candidate

1. In Candidate List, select **Edit** on a row.
2. Update the details and choose a candidate status.
3. Save updates the database and refreshes the list.

### Search, select, and delete

- Candidate List search checks name, phone, email, and status.
- Selecting a row makes that candidate available to the Voice Assistant. Double-clicking a row starts the browser voice flow.
- Delete asks for confirmation. Candidates with related interview or voice records cannot be deleted.
- Candidates whose status is exactly **Interview completed** are hidden from Candidate List. Their interview records remain in Past Interviews. The Resumes section continues to show candidates with stored resumes.

### Resume library

The Resumes section searches candidate and resume details. Select **Open resume** to retrieve the stored file. Supported formats are PDF, DOCX, and TXT.

## 5. Interview scheduling and reminders

### Schedule an interview

1. Open **Interviews**.
2. Select a candidate and an interviewer already stored in the database.
3. Choose a future date and time, duration, and optionally a meeting URL.
4. Submit the schedule.
5. The server creates a booked interview slot and a confirmed interview request, then changes the candidate status to **Interview scheduled**.
6. If SMTP is configured and both email addresses are available, the candidate and interviewer receive an email with the schedule and optional meeting URL. If email delivery is unavailable or fails, the interview remains saved and the UI displays a warning.
7. The scheduled-interview list and candidate data refresh.

Past dates and times are rejected when creating an interview. Quick date choices include Today, Tomorrow, and Next week.

### Reschedule an interview

1. In the Scheduled Interviews table, an HR/Admin user selects **Edit** for an active scheduled interview.
2. Choose a new date and time, then select **Save** or **Cancel**.
3. The server updates the existing interview slot, keeps its confirmation status, and rejects dates/times in the past.
4. If SMTP and both email addresses are available, the candidate and interviewer receive the updated schedule. If email delivery is unavailable, the schedule is still updated and the UI shows a warning.

### Daily login reminder

After interview data loads on login, a reminder popup opens. It lists interviews whose date matches the user's local current date, including candidate, interviewer, time, duration, and any meeting URL. If there are none, it displays an empty-state message. HR can dismiss it or open the interview schedule.

The greeting uses the user's local time: Good morning before noon, Good afternoon from noon until 5 PM, and Good evening from 5 PM onward.

## 6. Past interviews and candidate status

When the server loads candidates or interviews, it checks for interview dates earlier than the current date:

1. Confirmed, scheduled, or pending interview requests with past dates are marked **Completed**.
2. A default remark is added if the record has no remark.
3. If the candidate has no current or upcoming confirmed/scheduled interview, their candidate status changes from **Interview scheduled** to **Interview completed**.
4. The candidate list refreshes with the updated status. A candidate with another current/upcoming interview remains **Interview scheduled**.

Past interviews appear in the Past Interviews sidebar section. HR/Admin users can select **Edit** on a row, change status and remarks, then **Save** or **Cancel**. Available interview statuses are Confirmed, Completed, Missed, No Show, Cancelled, and Rescheduled. Saving updates the interview record and corresponding candidate status. The Past Interviews table intentionally does not display a Meeting column.

## 7. Voice assistant

### Browser voice flow

1. Select a candidate from Candidate List, then open Voice Assistant and start the interview. Double-clicking a candidate row is also a shortcut.
2. The browser uses speech synthesis to speak and the Web Speech API to listen. The candidate status changes to **Call in progress**.
3. The assistant speaks a greeting and asks scripted questions about the candidate's experience, specialty, location, relocation, compensation, and availability.
4. Each recognized response is shown in the transcript and sent to the voice-log API.
5. If the candidate cannot take the interview, the assistant asks for an available date/time. The response is stored as availability text, and a parsed date is stored when possible.
6. No speech updates the candidate status to **Call not answered** or **No response**. HR can stop the flow at any time.
7. If browser speech recognition is unavailable, the UI displays a support message.

### Optional phone call

The **Call assistant** action starts a Twilio call to the candidate. It requires Twilio credentials, a configured phone number, and a publicly reachable API URL. Twilio sends speech responses to the server, which continues the scripted prompts, stores transcripts, and records availability. If Twilio is not configured, the API reports that mobile calling is unavailable.

## 8. Data and API flows

The React/Vite client calls the Express API at `http://localhost:5000/api`. SQL Server is the persistent store.

| API route | Used for |
| --- | --- |
| `GET /api/health` | API/database health |
| `POST /api/auth/login` | Verify credentials and return user details |
| `POST /api/auth/register` | Create an HR account |
| `POST /api/auth/forgot-password` | Request a password-reset email |
| `POST /api/auth/reset-password` | Apply a valid reset token |
| `GET /api/candidates` | Load candidates and apply due past-interview updates |
| `POST /api/candidates` | Create a candidate |
| `PUT /api/candidates/:id` | Update a candidate |
| `DELETE /api/candidates/:id` | Delete a candidate when no related records prevent it |
| `POST /api/candidates/parse-resume` | Extract resume text and candidate details |
| `GET /api/candidates/:id/resume` | Open the stored resume |
| `POST /api/candidates/:id/availability` | Save spoken availability and parsed date/time |
| `GET /api/interviewers` | Load interviewer choices |
| `GET /api/interviews` | Load interviews and apply due past-interview updates |
| `POST /api/interviews/schedule` | Create a schedule and send configured email notifications |
| `PUT /api/interviews/:id/schedule` | Reschedule an active interview and send configured update emails |
| `PUT /api/interviews/:id` | Update a past interview's status/remarks and its candidate status |
| `POST /api/voice/log` | Save a browser voice transcript |
| `POST /api/voice/call` | Start an optional Twilio phone call |
| `POST /api/twilio/voice` and `/api/twilio/voice/answer` | Twilio voice prompts and response handling |

Main SQL tables are `Users`, `Candidates`, `Interviewers`, `InterviewSlots`, `InterviewRequests`, `VoiceCallLogs`, and `Notifications`. The Notifications table is defined in the schema but is not currently connected to a notification screen or API flow.

## 9. Setup and configuration

1. Create the `HRVoiceAssistant` SQL Server database using `database/schema.sql`.
2. Configure `server/.env` with database settings. SMTP is needed for email notifications and password-reset emails; Twilio settings and a public API URL are needed for phone calls.
3. Install dependencies in `client` and `server`.
4. Start the API with `npm start` in `server`.
5. Start the client with `npm run dev` in `client`.

The API also applies compatibility migrations at startup for schema columns used by the current application. Restart the API after changing server code or environment configuration.

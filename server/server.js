const express = require('express');
const cors = require('cors');
const sql = require('mssql/msnodesqlv8');
//const sql = require('mssql');
const bodyParser = require('body-parser');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');
const twilio = require('twilio');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(bodyParser.json({ limit: '10mb' }));

if (!process.env.DB_SERVER || !process.env.DB_DATABASE) {
  throw new Error('DB_SERVER and DB_DATABASE must be set in server/.env');
}

const dbServer = process.env.DB_SERVER;
const dbPort = Number(process.env.DB_PORT || 1433);
const dbDatabase = process.env.DB_DATABASE;
const useWindowsAuth = (process.env.DB_AUTH || 'windows').toLowerCase() === 'windows';
const dbUser = process.env.DB_USER || '';
const dbPassword = process.env.DB_PASSWORD || '';
const appUrl = process.env.APP_URL || 'http://localhost:3000';
const companyName = process.env.COMPANY_NAME || 'HR Voice Scheduler';
const publicApiUrl = process.env.PUBLIC_API_URL || '';
const twilioConfigured = Boolean(
  process.env.TWILIO_ACCOUNT_SID &&
  process.env.TWILIO_AUTH_TOKEN &&
  process.env.TWILIO_PHONE_NUMBER &&
  publicApiUrl
);
const twilioClient = twilioConfigured
  ? twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN)
  : null;
const mailConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD);
const mailer = mailConfigured
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE).toLowerCase() === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASSWORD
      }
    })
  : null;
const resumeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const allowedTypes = [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain'
    ];
    callback(null, allowedTypes.includes(file.mimetype));
  }
});
const authenticationPart = useWindowsAuth
  ? 'Trusted_Connection=Yes'
  : `Uid=${dbUser};Pwd={${dbPassword}}`;

const config = {
  server: dbServer,
  port: dbPort,
  database: dbDatabase,
  connectionString: `Driver={ODBC Driver 18 for SQL Server};Server=${dbServer},${dbPort};Database=${dbDatabase};${authenticationPart};TrustServerCertificate=Yes;`,
  options: {
    trustServerCertificate: true,
    trustedConnection: useWindowsAuth
  }
};

let dbReady = false;

async function connectToDatabase() {
  try {
    await sql.connect(config);
    await sql.query(`
      IF OBJECT_ID('PasswordResetTokens', 'U') IS NULL
      BEGIN
        CREATE TABLE PasswordResetTokens (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          UserId INT NOT NULL,
          TokenHash NVARCHAR(64) NOT NULL,
          ExpiresAt DATETIME NOT NULL,
          UsedAt DATETIME NULL,
          CONSTRAINT FK_PasswordResetTokens_Users FOREIGN KEY (UserId) REFERENCES Users(Id)
        );
      END
    `);
    await sql.query(`
      IF COL_LENGTH('Candidates', 'DateOfBirth') IS NULL ALTER TABLE Candidates ADD DateOfBirth DATE NULL;
      IF COL_LENGTH('Candidates', 'Designation') IS NULL ALTER TABLE Candidates ADD Designation NVARCHAR(150) NULL;
      IF COL_LENGTH('Candidates', 'Address') IS NULL ALTER TABLE Candidates ADD Address NVARCHAR(500) NULL;
      IF COL_LENGTH('Candidates', 'YearsOfExperience') IS NULL ALTER TABLE Candidates ADD YearsOfExperience DECIMAL(5, 2) NULL;
      IF COL_LENGTH('Candidates', 'HigherQualification') IS NULL ALTER TABLE Candidates ADD HigherQualification NVARCHAR(150) NULL;
      IF COL_LENGTH('Candidates', 'ResumeFileName') IS NULL ALTER TABLE Candidates ADD ResumeFileName NVARCHAR(255) NULL;
      IF COL_LENGTH('Candidates', 'ResumeContent') IS NULL ALTER TABLE Candidates ADD ResumeContent VARBINARY(MAX) NULL;
      IF COL_LENGTH('Candidates', 'ResumeContentType') IS NULL ALTER TABLE Candidates ADD ResumeContentType NVARCHAR(100) NULL;
      IF COL_LENGTH('Candidates', 'AvailableDate') IS NULL ALTER TABLE Candidates ADD AvailableDate DATETIME NULL;
      IF COL_LENGTH('Candidates', 'AvailabilityText') IS NULL ALTER TABLE Candidates ADD AvailabilityText NVARCHAR(MAX) NULL;
    `);
    await sql.query(`
      IF COL_LENGTH('InterviewSlots', 'MeetingLink') IS NULL
        ALTER TABLE InterviewSlots ADD MeetingLink NVARCHAR(500) NULL;
    `);
    await sql.query(`
      IF COL_LENGTH('InterviewRequests', 'Remarks') IS NULL
        ALTER TABLE InterviewRequests ADD Remarks NVARCHAR(500) NULL;
    `);
    dbReady = true;
    console.log('SQL Server connected successfully');
  } catch (error) {
    console.error('SQL Server connection failed:', error.message);
    dbReady = false;
  }
}

connectToDatabase();

async function extractResumeText(file) {
  if (file.mimetype === 'application/pdf') {
    const result = await pdfParse(file.buffer);
    return result.text;
  }

  if (file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const result = await mammoth.extractRawText({ buffer: file.buffer });
    return result.value;
  }

  return file.buffer.toString('utf8');
}

const mobileInterviewQuestions = [
  'How many years of professional experience do you have?',
  'What is your primary area of experience: Backend Development, Frontend Development, Full Stack Development, or QA Engineering?',
  'What is your current location?',
  'Are you comfortable relocating if the position requires it?',
  'What is your current CTC?',
  'What are your expected salary expectations?',
  'Which date and time would you be available for the interview?'
];

async function updateCandidateStatusById(candidateId, status) {
  const request = new sql.Request();
  request.input('id', sql.Int, candidateId);
  request.input('status', sql.NVarChar(50), status);
  await request.query('UPDATE Candidates SET Status = @status WHERE Id = @id');
}

async function updatePastInterviewStatuses() {
  await sql.query(`
    DECLARE @automaticPastRemark NVARCHAR(500) =
      N'Automatically marked completed because the scheduled interview date has passed.';

    UPDATE ir
    SET Status = 'Completed',
        Remarks = COALESCE(
          NULLIF(LTRIM(RTRIM(ir.Remarks)), ''),
          @automaticPastRemark
        )
    FROM InterviewRequests ir
    INNER JOIN InterviewSlots s ON s.Id = ir.SlotId
    WHERE s.SlotDate < CONVERT(date, GETDATE())
      AND ir.Status IN ('Confirmed', 'Scheduled', 'Pending');

    UPDATE ir
    SET Remarks = 'Automatically marked completed because the scheduled interview date has passed.'
    FROM InterviewRequests ir
    INNER JOIN InterviewSlots s ON s.Id = ir.SlotId
    WHERE s.SlotDate < CONVERT(date, GETDATE())
      AND ir.Status = 'Completed'
      AND NULLIF(LTRIM(RTRIM(ir.Remarks)), '') IS NULL;

    UPDATE ir
    SET Status = 'Confirmed',
        Remarks = NULL
    FROM InterviewRequests ir
    INNER JOIN InterviewSlots s ON s.Id = ir.SlotId
    WHERE s.SlotDate >= CONVERT(date, GETDATE())
      AND ir.Status = 'Completed'
      AND LTRIM(RTRIM(ir.Remarks)) = @automaticPastRemark;

    UPDATE c
    SET Status = 'Interview scheduled'
    FROM Candidates c
    WHERE c.Status = 'Interview completed'
      AND EXISTS (
        SELECT 1
        FROM InterviewRequests ir
        INNER JOIN InterviewSlots s ON s.Id = ir.SlotId
        WHERE ir.CandidateId = c.Id
          AND ir.Status IN ('Confirmed', 'Scheduled')
          AND s.SlotDate >= CONVERT(date, GETDATE())
      );

    UPDATE c
    SET Status = 'Interview completed'
    FROM Candidates c
    WHERE c.Status = 'Interview scheduled'
      AND EXISTS (
        SELECT 1
        FROM InterviewRequests ir
        INNER JOIN InterviewSlots s ON s.Id = ir.SlotId
        WHERE ir.CandidateId = c.Id
          AND ir.Status = 'Completed'
          AND s.SlotDate < CONVERT(date, GETDATE())
      )
      AND NOT EXISTS (
        SELECT 1
        FROM InterviewRequests ir
        INNER JOIN InterviewSlots s ON s.Id = ir.SlotId
        WHERE ir.CandidateId = c.Id
          AND s.SlotDate >= CONVERT(date, GETDATE())
          AND ir.Status IN ('Confirmed', 'Scheduled')
      );
  `);
}

async function saveVoiceTranscript(candidateId, transcript, outcome) {
  const request = new sql.Request();
  request.input('candidateId', sql.Int, candidateId);
  request.input('transcript', sql.NVarChar(sql.MAX), transcript || null);
  request.input('outcome', sql.NVarChar(100), outcome || null);
  await request.query(`
    INSERT INTO VoiceCallLogs (CandidateId, Transcript, Outcome)
    VALUES (@candidateId, @transcript, @outcome)
  `);
}

function parseCandidateAvailability(text) {
  const value = String(text || '').trim();
  const normalized = value.toLowerCase();
  const now = new Date();
  let date = null;

  if (/\btomorrow\b/.test(normalized)) {
    date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  } else if (/\btoday\b/.test(normalized)) {
    date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  } else {
    const numericDate = normalized.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
    if (numericDate) {
      const month = Number(numericDate[1]) - 1;
      const day = Number(numericDate[2]);
      let year = numericDate[3] ? Number(numericDate[3]) : now.getFullYear();
      if (year < 100) year += 2000;
      date = new Date(year, month, day);
    } else {
      const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
      const monthDate = normalized.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,\s*(\d{4}))?\b/);
      if (monthDate) {
        const month = monthNames.indexOf(monthDate[1]);
        const day = Number(monthDate[2]);
        const year = monthDate[3] ? Number(monthDate[3]) : now.getFullYear();
        date = new Date(year, month, day);
      } else {
        const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
        const weekdayMatch = normalized.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
        if (weekdayMatch) {
          const targetDay = weekdays.indexOf(weekdayMatch[1]);
          date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          const difference = (targetDay - date.getDay() + 7) % 7 || 7;
          date.setDate(date.getDate() + difference);
        }
      }
    }
  }

  const timeMatch = normalized.match(/\b(?:at\s*)?(1[0-2]|[0-9])(?::([0-5][0-9]))?\s*(am|pm)\b|\b(?:at\s*)?([01]?\d|2[0-3]):([0-5]\d)\b/);
  let timeFound = false;
  if (timeMatch) {
    timeFound = true;
    let hour;
    let minutes = 0;
    if (timeMatch[3]) {
      hour = Number(timeMatch[1]);
      minutes = Number(timeMatch[2] || 0);
      if (timeMatch[3] === 'pm' && hour !== 12) hour += 12;
      if (timeMatch[3] === 'am' && hour === 12) hour = 0;
    } else {
      hour = Number(timeMatch[4]);
      minutes = Number(timeMatch[5]);
    }
    if (date) {
      date.setHours(hour, minutes, 0, 0);
    }
  }

  if (date && date <= now) {
    date = null;
  }

  return {
    availableDate: date && timeFound ? date : null,
    parsed: Boolean(date && timeFound),
    text: value
  };
}

function escapeResumePattern(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const resumeFieldNames = [
  'full name', 'candidate name', 'email', 'phone', 'mobile', 'date of birth', 'dob',
  'designation', 'job title', 'position', 'current role', 'role', 'address',
  'current address', 'present address', 'permanent address', 'home address',
  'residential address', 'address/location', 'address / location',
  'location/address', 'location / address', 'location', 'current location',
  'present location', 'city', 'town', 'residence', 'hometown', 'based in',
  'residing in', 'years of experience', 'experience', 'qualification', 'education'
];

function findResumeValue(text, labels) {
  const labelPattern = labels
    .map(escapeResumePattern)
    .sort((first, second) => second.length - first.length)
    .join('|');
  const lineStart = `(?:^|[\\n\\r|;]|[\\t ]{2,})[\\t ]*(?:[^A-Za-z0-9\\s]{1,3}[\\t ]*)?(?:${labelPattern})\\b`;
  const separator = '(?:[\\t ]*[:=\\-–—][\\t ]*(?:\\r?\\n[\\t ]*)?|[\\t ]*\\r?\\n[\\t ]*|[\\t ]+)';
  const value = new RegExp(`${lineStart}${separator}([^\\n\\r|;]+)`, 'i').exec(text)?.[1] || '';
  const nextFieldLabels = resumeFieldNames
    .map(escapeResumePattern)
    .sort((first, second) => second.length - first.length)
    .join('|');
  const nextFieldPattern = new RegExp(
    `[\\t ]+(?:${nextFieldLabels})\\b[\\t ]*[:=\\-–—].*$`,
    'i'
  );
  return value.replace(nextFieldPattern, '').replace(/[|;,\\s]+$/, '').trim();
}

function findResumeSectionValue(text, labels) {
  const lines = text.split(/\n/).map((line) => line.trim().replace(/^[^A-Za-z0-9\s]{1,3}[\t ]*/, '')).filter(Boolean);
  const labelPattern = labels.map(escapeResumePattern).sort((first, second) => second.length - first.length).join('|');
  const sectionPattern = new RegExp(`^(?:${labelPattern})(?:\\s*[:=\\-–—]\\s*(.*))?$`, 'i');
  const sectionIndex = lines.findIndex((line) => sectionPattern.test(line));

  if (sectionIndex === -1) {
    return '';
  }

  const sectionMatch = lines[sectionIndex].match(sectionPattern);
  if (sectionMatch?.[1]?.trim()) {
    return sectionMatch[1].trim();
  }

  const sectionHeadings = /^(experience|work experience|employment|skills|technical skills|projects|certifications|achievements|references|personal details|contact|contact information|email|phone|mobile|address|current address|present address|permanent address|home address|residential address|address\s*\/\s*location|location\s*\/\s*address|location|current location|present location|city|town|residence|hometown|designation|job title|position|role|date of birth|dob|education|qualification|objective|summary)(?:\s*[:= \-–—].*)?$/i;
  const values = [];
  for (const line of lines.slice(sectionIndex + 1)) {
    if (sectionHeadings.test(line)) {
      break;
    }

    values.push(line);
    if (values.length === 4) {
      break;
    }
  }

  return values.join(', ');
}

function extractQualification(text) {
  const qualifications = [
    { pattern: /\bM\s*\.??\s*Tech\b/i, value: 'M.Tech' },
    { pattern: /\bB\s*\.??\s*Tech\b/i, value: 'B.Tech' },
    { pattern: /\bM\s*\.??\s*E\b/i, value: 'M.E' },
    { pattern: /\bB\s*\.??\s*E\b/i, value: 'B.E' },
    { pattern: /\bM\s*\.??\s*CA\b/i, value: 'MCA' },
    { pattern: /\bB\s*\.??\s*CA\b/i, value: 'BCA' },
    { pattern: /\bM\s*\.??\s*BA\b/i, value: 'MBA' },
    { pattern: /\bB\s*\.??\s*BA\b/i, value: 'BBA' },
    { pattern: /\bM\s*\.??\s*Sc\b/i, value: 'M.Sc' },
    { pattern: /\bB\s*\.??\s*Sc\b/i, value: 'B.Sc' },
    { pattern: /\bPh\s*\.??\s*D\b/i, value: 'Ph.D' },
    { pattern: /\bDiploma\b/i, value: 'Diploma' }
  ];

  return qualifications.find((qualification) => qualification.pattern.test(text))?.value || '';
}

function extractDesignation(text) {
  const roles = [
    'Senior Software Engineer',
    'Software Engineer',
    'Full Stack Developer',
    'Backend Developer',
    'Frontend Developer',
    'Quality Assurance Engineer',
    'QA Engineer',
    'Data Scientist',
    'Data Analyst',
    'Business Analyst',
    'Project Manager',
    'Product Manager',
    'DevOps Engineer',
    'Cloud Engineer',
    'UI/UX Designer',
    'Graphic Designer',
    'HR Manager',
    'Human Resources Specialist',
    'Operations Manager',
    'Sales Executive',
    'Marketing Specialist',
    'Web Developer',
    'Accountant',
    'Consultant',
    'Recruiter',
    'Designer',
    'Developer',
    'Engineer',
    'Analyst',
    'Manager',
    'Administrator',
    'Specialist',
    'Executive',
    'Intern'
  ].sort((first, second) => second.length - first.length);
  const rolePattern = new RegExp(`\\b(${roles.map(escapeResumePattern).join('|')})\\b`, 'i');
  return text.match(rolePattern)?.[1] || '';
}

function extractAddress(text) {
  const lines = text.split(/\n/).map((line) => line.trim().replace(/^[^A-Za-z0-9\s]{1,3}[\t ]*/, '')).filter(Boolean);
  const addressCandidates = lines.filter((line) => {
    const hasStreetAddress = /\b\d{1,6}\s+[\w.-]+(?:\s+[\w.-]+){0,6}\s+(?:road|street|st|avenue|ave|lane|drive|dr|nagar|block|phase|flat|apartment|colony|sector)\b/i.test(line);
    const looksLikeLocation = /\b\d{5,6}(?:-\d{4})?\b/.test(line)
      || /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i.test(line)
      || /,\s*(?:India|Karnataka|Delhi|Maharashtra|Uttar Pradesh|Haryana|California|New York|Texas|United States|USA|United Kingdom|UK|Canada|Australia)\b/i.test(line)
      || hasStreetAddress;
    const looksLikeEmploymentDate = /\b(?:present|current|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|20\d{2})\b/i.test(line);
    return looksLikeLocation && !/@/.test(line) && !looksLikeEmploymentDate;
  });

  const rankedAddress = addressCandidates.sort((first, second) => {
    const score = (line) => {
      let value = 0;
      if (/\b(?:sector|road|street|nagar|block|phase|flat|apartment|lane|colony)\b/i.test(line)) value += 3;
      if (/\b\d{5,6}(?:-\d{4})?\b/.test(line)) value += 2;
      if (/\b(?:karnataka|uttar pradesh|delhi|maharashtra|haryana|california|new york|texas|united states|usa|united kingdom|uk|canada|australia)\b/i.test(line)) value += 1;
      return value;
    };

    return score(second) - score(first);
  })[0] || '';

  return rankedAddress;
}

function parseResumeDetails(text, fileName = '') {
  const cleanText = text.replace(/\r/g, '');
  const lines = cleanText.split(/\n/).map((line) => line.trim()).filter(Boolean);
  const labeledName = findResumeValue(cleanText, ['full name', 'candidate name']);
  const fileStem = fileName.replace(/\.[^.]+$/, '');
  const fileNameParts = fileStem.split(/\s*-\s*/);
  const fileNameFallback = fileNameParts[0]
    .replace(/[_-]+/g, ' ')
    .replace(/\b(resume|cv|curriculum vitae)\b/gi, '')
    .replace(/\d+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const fileDesignationFallback = fileNameParts.slice(1).join(' - ').trim();
  const designationFromResume = extractDesignation(cleanText);
  const contactPattern = /@|\d{4,}|,|resume|curriculum vitae|objective|experience|education/i;
  const readableNameLine = lines.find((line) => {
    const words = line.split(/\s+/);
    return words.length >= 1 && words.length <= 4 && !contactPattern.test(line) && /^[A-Za-z .'-]+$/.test(line);
  });
  const roleLine = lines.slice(0, 12).find((line) => (
    extractDesignation(line)
    && line.length <= 100
    && !/@/.test(line)
    && !/\d{4,}/.test(line)
    && !/^(?:skills?|experience|projects?|education|summary|objective)\b/i.test(line)
  ));
  const roleLineName = roleLine
    ? roleLine.replace(new RegExp(`\\s*[-|,]?\\s*${extractDesignation(roleLine)}\\s*$`, 'i'), '').trim()
    : '';
  const fullName = labeledName || roleLineName || readableNameLine || fileNameFallback || '';
  const nameWithoutDesignation = fullName.replace(new RegExp(`\\s*[-|,]?\\s*${extractDesignation(fullName)}\\s*$`, 'i'), '').trim();
  const nameParts = nameWithoutDesignation.split(/\s+/);
  const email = cleanText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || '';
  const phone = cleanText.match(/(?:\+?\d[\d\s().-]{8,}\d)/)?.[0]?.trim() || '';
  const experience = cleanText.match(/(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)(?:\s+of\s+experience)?/i)?.[1] || '';
  const addressLabels = [
    'current address',
    'present address',
    'permanent address',
    'home address',
    'residential address',
    'address/location',
    'address / location',
    'location/address',
    'location / address',
    'address',
    'current location',
    'present location',
    'location',
    'city',
    'town',
    'residence',
    'hometown',
    'based in',
    'residing in'
  ];
  const address = findResumeSectionValue(cleanText, addressLabels)
    || findResumeValue(cleanText, addressLabels)
    || extractAddress(cleanText);
  const designation = findResumeValue(cleanText, ['current designation', 'designation', 'professional title', 'job title', 'job role', 'current position', 'position', 'current role', 'role'])
    || (roleLine ? extractDesignation(roleLine) : '')
    || designationFromResume
    || fileDesignationFallback;

  return {
    firstName: nameParts[0] || '',
    lastName: nameParts.slice(1).join(' '),
    email,
    phone,
    dateOfBirth: findResumeValue(cleanText, ['date of birth', 'dob']),
    designation,
    address,
    yearsOfExperience: experience,
    higherQualification: extractQualification(cleanText),
    rawText: cleanText.slice(0, 2000)
  };
}

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    database: dbReady ? 'connected' : 'not connected'
  });
});

app.post('/api/auth/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required.' });
  }

  try {
    if (!dbReady) {
      return res.status(503).json({ message: 'Database is not connected' });
    }

    const request = new sql.Request();
    request.input('email', sql.NVarChar(150), email);
    const result = await request.query(`
      SELECT TOP 1 Id, Name, Email, PasswordHash, Role
      FROM Users
      WHERE LOWER(Email) = @email
    `);
    const user = result.recordset[0];

    if (!user || !(await bcrypt.compare(password, user.PasswordHash))) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    res.json({
      user: {
        id: user.Id,
        name: user.Name,
        email: user.Email,
        role: user.Role,
        company: companyName
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/auth/register', async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (!name || !email || password.length < 8) {
    return res.status(400).json({ message: 'Name, email, and a password of at least 8 characters are required.' });
  }

  try {
    if (!dbReady) {
      return res.status(503).json({ message: 'Database is not connected' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const request = new sql.Request();
    request.input('name', sql.NVarChar(100), name);
    request.input('email', sql.NVarChar(150), email);
    request.input('passwordHash', sql.NVarChar(255), passwordHash);
    const result = await request.query(`
      INSERT INTO Users (Name, Email, PasswordHash, Role)
      OUTPUT INSERTED.Id, INSERTED.Name, INSERTED.Email, INSERTED.Role
      VALUES (@name, @email, @passwordHash, 'HR')
    `);
    const user = result.recordset[0];

    res.status(201).json({
      user: {
        id: user.Id,
        name: user.Name,
        email: user.Email,
        role: user.Role,
        company: companyName
      }
    });
  } catch (error) {
    if (error.number === 2627 || error.number === 2601) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }

    res.status(500).json({ error: error.message });
  }
});

app.post('/api/auth/forgot-password', async (req, res) => {
  const email = String(req.body.email || '').trim();

  if (!email) {
    return res.status(400).json({ message: 'Enter your work email to continue.' });
  }

  if (!mailConfigured) {
    return res.status(503).json({ message: 'Recovery email is not configured. Add SMTP settings to server/.env.' });
  }

  try {
    if (!dbReady) {
      return res.status(503).json({ message: 'Database is not connected' });
    }

    const request = new sql.Request();
    request.input('email', sql.NVarChar(150), email.toLowerCase());
    const result = await request.query('SELECT TOP 1 Id, Email FROM Users WHERE LOWER(Email) = @email');
    const user = result.recordset[0];

    if (user) {
      const resetToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
      const tokenRequest = new sql.Request();
      tokenRequest.input('userId', sql.Int, user.Id);
      tokenRequest.input('tokenHash', sql.NVarChar(64), tokenHash);
      await tokenRequest.query(`
        INSERT INTO PasswordResetTokens (UserId, TokenHash, ExpiresAt)
        VALUES (@userId, @tokenHash, DATEADD(MINUTE, 30, GETDATE()))
      `);

      const resetLink = `${appUrl}/?reset=${resetToken}`;
      await mailer.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: user.Email,
        subject: 'Reset your HR Voice Scheduler password',
        text: `Reset your password using this link. It expires in 30 minutes: ${resetLink}`,
        html: `<p>Reset your HR Voice Scheduler password using the link below.</p><p><a href="${resetLink}">Reset password</a></p><p>This link expires in 30 minutes.</p>`
      });
    }

    res.json({ message: 'If an account exists for that email, a password reset link has been sent.' });
  } catch (error) {
    console.error('Password recovery email failed:', error.message);
    res.status(500).json({ message: 'The recovery email could not be sent. Check the SMTP settings.' });
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  const token = String(req.body.token || '');
  const password = String(req.body.password || '');

  if (!token || password.length < 8) {
    return res.status(400).json({ message: 'A valid reset link and a password of at least 8 characters are required.' });
  }

  try {
    if (!dbReady) {
      return res.status(503).json({ message: 'Database is not connected' });
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const request = new sql.Request();
    request.input('tokenHash', sql.NVarChar(64), tokenHash);
    const result = await request.query(`
      SELECT TOP 1 Id, UserId
      FROM PasswordResetTokens
      WHERE TokenHash = @tokenHash AND UsedAt IS NULL AND ExpiresAt > GETDATE()
    `);
    const resetToken = result.recordset[0];

    if (!resetToken) {
      return res.status(400).json({ message: 'This reset link is invalid or has expired.' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const updateRequest = new sql.Request();
    updateRequest.input('userId', sql.Int, resetToken.UserId);
    updateRequest.input('passwordHash', sql.NVarChar(255), passwordHash);
    updateRequest.input('tokenId', sql.Int, resetToken.Id);
    await updateRequest.query(`
      UPDATE Users SET PasswordHash = @passwordHash WHERE Id = @userId;
      UPDATE PasswordResetTokens SET UsedAt = GETDATE() WHERE Id = @tokenId;
    `);

    res.json({ message: 'Password updated successfully. You can now sign in.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/candidates', async (req, res) => {
  try {
    if (!dbReady) {
      return res.status(503).json({ message: 'Database is not connected' });
    }

    await updatePastInterviewStatuses();
    const result = await sql.query(`
      SELECT Id, FirstName, LastName, Phone, Email, DateOfBirth, Designation,
             Address, YearsOfExperience, HigherQualification, ResumeFileName,
             Status, CreatedAt, AvailableDate, AvailabilityText
      FROM Candidates
      ORDER BY CreatedAt DESC
    `);
    res.json(result.recordset);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/candidates/:id/resume', async (req, res) => {
  const candidateId = Number(req.params.id);
  if (!Number.isInteger(candidateId) || candidateId <= 0) {
    return res.status(400).send('Invalid candidate id.');
  }

  try {
    if (!dbReady) {
      return res.status(503).send('Database is not connected.');
    }

    const request = new sql.Request();
    request.input('id', sql.Int, candidateId);
    const result = await request.query(`
      SELECT ResumeFileName, ResumeContent, ResumeContentType
      FROM Candidates
      WHERE Id = @id
    `);
    const resume = result.recordset[0];
    if (!resume || !resume.ResumeContent) {
      return res.status(404).send('Resume not found for this candidate.');
    }

    const supportedContentTypes = new Set([
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain'
    ]);
    const contentType = supportedContentTypes.has(resume.ResumeContentType)
      ? resume.ResumeContentType
      : 'application/octet-stream';
    const fileName = encodeURIComponent(resume.ResumeFileName || `candidate-${candidateId}-resume`)
      .replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${fileName}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(resume.ResumeContent);
  } catch (error) {
    console.error('Error opening candidate resume:', error);
    res.status(500).send('Resume could not be opened.');
  }
});

app.post('/api/candidates/parse-resume', resumeUpload.single('resume'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: 'Upload a PDF, DOCX, or TXT resume.' });
  }

  try {
    const text = await extractResumeText(req.file);
    const details = parseResumeDetails(text, req.file.originalname);
    res.json({
      fileName: req.file.originalname,
      resumeData: req.file.buffer.toString('base64'),
      resumeContentType: req.file.mimetype,
      details
    });
  } catch (error) {
    res.status(422).json({ message: 'The resume could not be read. Please check the file and try again.' });
  }
});

app.post('/api/candidates', async (req, res) => {
  const {
    firstName,
    lastName,
    phone,
    email,
    dateOfBirth,
    designation,
    address,
    yearsOfExperience,
    higherQualification,
    resumeFileName,
    resumeData,
    resumeContentType
  } = req.body;

  try {
    if (!dbReady) {
      return res.status(503).json({ message: 'Database is not connected' });
    }

    const request = new sql.Request();
    request.input('firstName', sql.NVarChar(100), firstName);
    request.input('lastName', sql.NVarChar(100), lastName);
    request.input('phone', sql.NVarChar(20), phone);
    request.input('email', sql.NVarChar(150), email || null);
    request.input('dateOfBirth', sql.Date, dateOfBirth || null);
    request.input('designation', sql.NVarChar(150), designation || null);
    request.input('address', sql.NVarChar(500), address || null);
    request.input('yearsOfExperience', sql.Decimal(5, 2), yearsOfExperience || null);
    request.input('higherQualification', sql.NVarChar(150), higherQualification || null);
    request.input('resumeFileName', sql.NVarChar(255), resumeFileName || null);
    request.input('resumeContent', sql.VarBinary(sql.MAX), resumeData ? Buffer.from(resumeData, 'base64') : null);
    request.input('resumeContentType', sql.NVarChar(100), resumeContentType || null);

    const result = await request.query(`
      INSERT INTO Candidates (FirstName, LastName, Phone, Email, DateOfBirth, Designation, Address, YearsOfExperience, HigherQualification, ResumeFileName, ResumeContent, ResumeContentType, Status)
      VALUES (@firstName, @lastName, @phone, @email, @dateOfBirth, @designation, @address, @yearsOfExperience, @higherQualification, @resumeFileName, @resumeContent, @resumeContentType, 'New')
    `);

    res.status(201).json({
      message: 'Candidate created successfully',
      affectedRows: result.rowsAffected[0]
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/candidates/:id', async (req, res) => {
  const candidateId = Number(req.params.id);
  const {
    firstName,
    lastName,
    phone,
    email,
    status,
    dateOfBirth,
    designation,
    address,
    yearsOfExperience,
    higherQualification,
    resumeFileName,
    resumeData,
    resumeContentType
  } = req.body;

  if (!Number.isInteger(candidateId) || !firstName || !lastName || !phone) {
    return res.status(400).json({ message: 'Candidate id, first name, last name, and phone are required.' });
  }

  try {
    if (!dbReady) {
      return res.status(503).json({ message: 'Database is not connected' });
    }

    const request = new sql.Request();
    request.input('id', sql.Int, candidateId);
    request.input('firstName', sql.NVarChar(100), firstName);
    request.input('lastName', sql.NVarChar(100), lastName);
    request.input('phone', sql.NVarChar(20), phone);
    request.input('email', sql.NVarChar(150), email || null);
    request.input('status', sql.NVarChar(50), status || 'New');
    request.input('dateOfBirth', sql.Date, dateOfBirth || null);
    request.input('designation', sql.NVarChar(150), designation || null);
    request.input('address', sql.NVarChar(500), address || null);
    request.input('yearsOfExperience', sql.Decimal(5, 2), yearsOfExperience || null);
    request.input('higherQualification', sql.NVarChar(150), higherQualification || null);
    request.input('resumeFileName', sql.NVarChar(255), resumeFileName || null);
    request.input('resumeContent', sql.VarBinary(sql.MAX), resumeData ? Buffer.from(resumeData, 'base64') : null);
    request.input('resumeContentType', sql.NVarChar(100), resumeContentType || null);

    const result = await request.query(`
      UPDATE Candidates
      SET FirstName = @firstName,
          LastName = @lastName,
          Phone = @phone,
          Email = @email,
          Status = @status,
          DateOfBirth = @dateOfBirth,
          Designation = @designation,
          Address = @address,
          YearsOfExperience = @yearsOfExperience,
          HigherQualification = @higherQualification,
          ResumeFileName = COALESCE(@resumeFileName, ResumeFileName),
          ResumeContent = COALESCE(@resumeContent, ResumeContent),
          ResumeContentType = COALESCE(@resumeContentType, ResumeContentType)
      WHERE Id = @id
    `);

    if (result.rowsAffected[0] === 0) {
      return res.status(404).json({ message: 'Candidate not found' });
    }

    res.json({ message: 'Candidate updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/candidates/:id', async (req, res) => {
  const candidateId = Number(req.params.id);

  if (!Number.isInteger(candidateId)) {
    return res.status(400).json({ message: 'A valid candidate id is required.' });
  }

  try {
    if (!dbReady) {
      return res.status(503).json({ message: 'Database is not connected' });
    }

    const request = new sql.Request();
    request.input('id', sql.Int, candidateId);

    const result = await request.query('DELETE FROM Candidates WHERE Id = @id');

    if (result.rowsAffected[0] === 0) {
      return res.status(404).json({ message: 'Candidate not found' });
    }

    res.json({ message: 'Candidate deleted successfully' });
  } catch (error) {
    if (error.number === 547) {
      return res.status(409).json({ message: 'This candidate has related interview or voice records and cannot be deleted.' });
    }

    res.status(500).json({ error: error.message });
  }
});

app.post('/api/candidates/:id/availability', async (req, res) => {
  const candidateId = Number(req.params.id);
  const transcript = String(req.body.transcript || '').trim();

  if (!candidateId || !transcript) {
    return res.status(400).json({ message: 'Candidate and availability text are required.' });
  }

  try {
    if (!dbReady) return res.status(503).json({ message: 'Database is not connected' });

    const availability = parseCandidateAvailability(transcript);
    const request = new sql.Request();
    request.input('id', sql.Int, candidateId);
    request.input('availabilityText', sql.NVarChar(sql.MAX), transcript);
    request.input('availableDate', sql.DateTime, availability.availableDate);
    request.input('status', sql.NVarChar(50), 'Available date received');
    await request.query(`
      UPDATE Candidates
      SET AvailabilityText = @availabilityText,
          AvailableDate = @availableDate,
          Status = @status
      WHERE Id = @id
    `);

    const formattedDate = availability.availableDate
      ? availability.availableDate.toLocaleString('en-IN', { dateStyle: 'full', timeStyle: 'short' })
      : null;

    res.json({
      parsed: availability.parsed,
      availableDate: availability.availableDate ? availability.availableDate.toISOString() : null,
      formattedDate,
      message: formattedDate
        ? `Candidate availability saved for ${formattedDate}.`
        : 'Candidate availability text was saved, but the date and time could not be parsed.'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/voice/call', async (req, res) => {
  const candidateId = Number(req.body.candidateId);

  if (!twilioConfigured) {
    return res.status(503).json({ message: 'Mobile calling is not configured. Add Twilio settings to server/.env.' });
  }

  try {
    if (!dbReady) {
      return res.status(503).json({ message: 'Database is not connected' });
    }

    const request = new sql.Request();
    request.input('id', sql.Int, candidateId);
    const result = await request.query('SELECT TOP 1 Id, FirstName, Phone, Designation FROM Candidates WHERE Id = @id');
    const candidate = result.recordset[0];

    if (!candidate) {
      return res.status(404).json({ message: 'Candidate not found' });
    }

    const call = await twilioClient.calls.create({
      to: candidate.Phone,
      from: process.env.TWILIO_PHONE_NUMBER,
      url: `${publicApiUrl}/api/twilio/voice?candidateId=${candidate.Id}`,
      method: 'POST'
    });
    await updateCandidateStatusById(candidate.Id, 'Call in progress');

    res.status(201).json({ message: `Calling ${candidate.FirstName}`, callSid: call.sid });
  } catch (error) {
    res.status(502).json({ message: 'The mobile call could not be started.', error: error.message });
  }
});

app.post('/api/twilio/voice', async (req, res) => {
  const candidateId = Number(req.query.candidateId);
  const response = new twilio.twiml.VoiceResponse();

  try {
    const request = new sql.Request();
    request.input('id', sql.Int, candidateId);
    const result = await request.query('SELECT TOP 1 FirstName, Designation FROM Candidates WHERE Id = @id');
    const candidate = result.recordset[0];

    if (!candidate) {
      response.say('We could not find your candidate record. Goodbye.');
      response.hangup();
      return res.type('text/xml').send(response.toString());
    }

    const greeting = `Hi ${candidate.FirstName}, this is an HR assistant from ${companyName} calling regarding your ${candidate.Designation || 'job'} application. Is this a good time to talk for a couple of minutes?`;
    const gather = response.gather({
      input: 'speech',
      action: `${publicApiUrl}/api/twilio/voice/answer?candidateId=${candidateId}&step=0`,
      method: 'POST',
      speechTimeout: 'auto'
    });
    gather.say(greeting);
    response.say('We did not hear a response. Goodbye.');
    response.hangup();
  } catch (error) {
    response.say('There was a technical problem. Goodbye.');
    response.hangup();
  }

  res.type('text/xml').send(response.toString());
});

app.post('/api/twilio/voice/answer', async (req, res) => {
  const candidateId = Number(req.query.candidateId);
  const step = Number(req.query.step);
  const transcript = String(req.body.SpeechResult || '').trim();
  const answer = transcript.toLowerCase();
  const response = new twilio.twiml.VoiceResponse();

  try {
    if (!transcript) {
      await updateCandidateStatusById(candidateId, step === 0 ? 'Call not answered' : 'No response');
      response.say('We did not hear a response. Goodbye.');
      response.hangup();
      return res.type('text/xml').send(response.toString());
    }

    await saveVoiceTranscript(candidateId, transcript, 'Mobile interview in progress');

    if (step === 0 && !/yes|sure|okay|fine|good/i.test(answer)) {
      await updateCandidateStatusById(candidateId, 'Available date requested');
      const gather = response.gather({ input: 'speech', action: `${publicApiUrl}/api/twilio/voice/answer?candidateId=${candidateId}&step=-1`, method: 'POST', speechTimeout: 'auto' });
      gather.say('No problem. Please tell me the date and time when you would be available.');
      response.say('We did not hear a response. Goodbye.');
      response.hangup();
      return res.type('text/xml').send(response.toString());
    }

    if (step === -1) {
      const availability = parseCandidateAvailability(transcript);
      const availabilityRequest = new sql.Request();
      availabilityRequest.input('id', sql.Int, candidateId);
      availabilityRequest.input('availabilityText', sql.NVarChar(sql.MAX), transcript);
      availabilityRequest.input('availableDate', sql.DateTime, availability.availableDate);
      availabilityRequest.input('status', sql.NVarChar(50), 'Available date received');
      await availabilityRequest.query(`
        UPDATE Candidates
        SET AvailabilityText = @availabilityText,
            AvailableDate = @availableDate,
            Status = @status
        WHERE Id = @id
      `);
      await saveVoiceTranscript(candidateId, transcript, 'Available date received');
      const formattedDate = availability.availableDate
        ? availability.availableDate.toLocaleString('en-IN', { dateStyle: 'full', timeStyle: 'short' })
        : null;
      response.say(formattedDate
        ? `Thank you. I have noted your availability as ${formattedDate}. HR will follow up with the interview details.`
        : `Thank you. I have noted ${transcript} as your availability. HR will follow up with the interview details.`);
      response.hangup();
      return res.type('text/xml').send(response.toString());
    }

    const questionIndex = step - 1;
    if (questionIndex === mobileInterviewQuestions.length - 1) {
      const availability = parseCandidateAvailability(transcript);
      const availabilityRequest = new sql.Request();
      availabilityRequest.input('id', sql.Int, candidateId);
      availabilityRequest.input('availabilityText', sql.NVarChar(sql.MAX), transcript);
      availabilityRequest.input('availableDate', sql.DateTime, availability.availableDate);
      availabilityRequest.input('status', sql.NVarChar(50), 'Available date received');
      await availabilityRequest.query(`
        UPDATE Candidates
        SET AvailabilityText = @availabilityText,
            AvailableDate = @availableDate,
            Status = @status
        WHERE Id = @id
      `);
      await saveVoiceTranscript(candidateId, transcript, 'Available date received');
      const formattedDate = availability.availableDate
        ? availability.availableDate.toLocaleString('en-IN', { dateStyle: 'full', timeStyle: 'short' })
        : null;
      response.say(formattedDate
        ? `Thank you. I have noted your availability as ${formattedDate}. HR will follow up with the interview details.`
        : `Thank you. I have noted ${transcript} as your availability. HR will follow up with the interview details.`);
      response.hangup();
      return res.type('text/xml').send(response.toString());
    }

    const nextQuestionIndex = questionIndex + 1;
    const gather = response.gather({
      input: 'speech',
      action: `${publicApiUrl}/api/twilio/voice/answer?candidateId=${candidateId}&step=${nextQuestionIndex + 1}`,
      method: 'POST',
      speechTimeout: 'auto'
    });
    gather.say(mobileInterviewQuestions[nextQuestionIndex]);
    response.say('We did not hear a response. Goodbye.');
    response.hangup();
  } catch (error) {
    response.say('There was a technical problem. Goodbye.');
    response.hangup();
  }

  res.type('text/xml').send(response.toString());
});

app.get('/api/interviewers', async (req, res) => {
  try {
    if (!dbReady) return res.status(503).json({ message: 'Database is not connected' });
    const result = await sql.query('SELECT Id, Name, Email, Phone FROM Interviewers ORDER BY Name');
    res.json(result.recordset);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/interviews', async (req, res) => {
  try {
    if (!dbReady) return res.status(503).json({ message: 'Database is not connected' });
    await updatePastInterviewStatuses();
    const result = await sql.query(`
      SELECT ir.Id, ir.Status, ir.Remarks, ir.RequestedAt, ir.ConfirmedAt,
             c.Id AS CandidateId, c.FirstName, c.LastName, c.Email AS CandidateEmail,
             i.Id AS InterviewerId, i.Name AS InterviewerName, i.Email AS InterviewerEmail,
             s.SlotDate, s.DurationMinutes, s.MeetingLink
      FROM InterviewRequests ir
      JOIN Candidates c ON c.Id = ir.CandidateId
      JOIN Interviewers i ON i.Id = ir.InterviewerId
      JOIN InterviewSlots s ON s.Id = ir.SlotId
      ORDER BY s.SlotDate DESC
    `);
    res.json(result.recordset);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/interviews/:id/schedule', async (req, res) => {
  const interviewId = Number(req.params.id);
  const { date, time } = req.body;

  if (!Number.isInteger(interviewId) || interviewId <= 0) {
    return res.status(400).json({ message: 'A valid interview id is required.' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time || '')) {
    return res.status(400).json({ message: 'Select a valid interview date and time.' });
  }

  const slotDate = new Date(`${date}T${time}:00`);
  const [year, month, day] = date.split('-').map(Number);
  if (
    Number.isNaN(slotDate.getTime())
    || slotDate.getFullYear() !== year
    || slotDate.getMonth() !== month - 1
    || slotDate.getDate() !== day
  ) {
    return res.status(400).json({ message: 'Select a valid interview date and time.' });
  }
  if (slotDate <= new Date()) {
    return res.status(400).json({ message: 'Interview date and time must be in the future.' });
  }

  try {
    if (!dbReady) return res.status(503).json({ message: 'Database is not connected' });

    const request = new sql.Request();
    request.input('id', sql.Int, interviewId);
    request.input('slotDate', sql.DateTime, slotDate);
    const result = await request.query(`
      SET XACT_ABORT ON;
      BEGIN TRY
        BEGIN TRANSACTION;

        DECLARE @RescheduledInterview TABLE (
          Id INT,
          CandidateId INT,
          InterviewerId INT,
          SlotId INT
        );

        INSERT INTO @RescheduledInterview (Id, CandidateId, InterviewerId, SlotId)
        SELECT ir.Id, ir.CandidateId, ir.InterviewerId, ir.SlotId
        FROM InterviewRequests ir WITH (UPDLOCK, HOLDLOCK)
        INNER JOIN InterviewSlots s WITH (UPDLOCK, HOLDLOCK) ON s.Id = ir.SlotId
        WHERE ir.Id = @id
          AND ir.Status IN ('Confirmed', 'Scheduled')
          AND s.SlotDate >= CONVERT(date, GETDATE());

        IF NOT EXISTS (SELECT 1 FROM @RescheduledInterview)
        BEGIN
          ROLLBACK TRANSACTION;
          SELECT CAST(0 AS bit) AS Updated;
        END
        ELSE
        BEGIN
          UPDATE s
          SET SlotDate = @slotDate
          FROM InterviewSlots s
          INNER JOIN @RescheduledInterview scheduled ON scheduled.SlotId = s.Id;

          UPDATE c
          SET Status = 'Interview scheduled'
          FROM Candidates c
          INNER JOIN @RescheduledInterview scheduled ON scheduled.CandidateId = c.Id;

          SELECT CAST(1 AS bit) AS Updated,
                 ir.Id, ir.CandidateId, ir.Status, ir.Remarks,
                 c.FirstName, c.LastName, c.Email AS CandidateEmail,
                 i.Name AS InterviewerName, i.Email AS InterviewerEmail,
                 s.SlotDate, s.DurationMinutes, s.MeetingLink
          FROM @RescheduledInterview scheduled
          INNER JOIN InterviewRequests ir ON ir.Id = scheduled.Id
          INNER JOIN Candidates c ON c.Id = scheduled.CandidateId
          INNER JOIN Interviewers i ON i.Id = scheduled.InterviewerId
          INNER JOIN InterviewSlots s ON s.Id = scheduled.SlotId;

          COMMIT TRANSACTION;
        END
      END TRY
      BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        THROW;
      END CATCH
    `);

    const { Updated, ...interview } = result.recordset[0] || {};
    if (!Updated) {
      return res.status(404).json({ message: 'Scheduled interview not found or is no longer active.' });
    }

    let mailSent = false;
    let message = '';
    if (!mailer) {
      message = 'Interview time updated, but email was not sent because SMTP is not configured.';
    } else if (!interview.CandidateEmail || !interview.InterviewerEmail) {
      message = 'Interview time updated, but an email address is missing for the candidate or interviewer.';
    } else {
      const formattedDate = new Date(interview.SlotDate).toLocaleString(undefined, {
        dateStyle: 'full',
        timeStyle: 'short'
      });
      const meeting = interview.MeetingLink
        ? `<p><strong>Meeting link:</strong> <a href="${interview.MeetingLink}">${interview.MeetingLink}</a></p>`
        : '';
      try {
        await mailer.sendMail({
          from: process.env.SMTP_FROM || process.env.SMTP_USER,
          to: [interview.CandidateEmail, interview.InterviewerEmail].join(','),
          subject: `Interview rescheduled: ${interview.FirstName} ${interview.LastName}`,
          html: `
            <p>Hello,</p>
            <p>The interview schedule has been updated.</p>
            <p><strong>Candidate:</strong> ${interview.FirstName} ${interview.LastName}<br>
            <strong>Interviewer:</strong> ${interview.InterviewerName}<br>
            <strong>New date and time:</strong> ${formattedDate}<br>
            <strong>Duration:</strong> ${interview.DurationMinutes} minutes</p>
            ${meeting}
            <p>Regards,<br>${companyName}</p>
          `
        });
        mailSent = true;
      } catch (mailError) {
        console.error('Interview time updated, but notification email delivery failed.', {
          code: mailError.code,
          responseCode: mailError.responseCode
        });
        message = 'Interview time updated, but email could not be sent. Check SMTP credentials.';
      }
    }

    res.json({
      interview,
      mailSent,
      message: mailSent ? 'Interview time updated and notifications sent.' : message
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/interviews/:id', async (req, res) => {
  const interviewId = Number(req.params.id);
  const { status, remarks } = req.body;
  const allowedStatuses = ['Confirmed', 'Completed', 'Missed', 'No Show', 'Cancelled', 'Rescheduled'];

  if (!Number.isInteger(interviewId) || interviewId <= 0) {
    return res.status(400).json({ message: 'A valid interview id is required.' });
  }
  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ message: 'Select a valid interview status.' });
  }
  if (typeof remarks !== 'string' || remarks.length > 500) {
    return res.status(400).json({ message: 'Remarks must be 500 characters or fewer.' });
  }

  try {
    if (!dbReady) return res.status(503).json({ message: 'Database is not connected' });

    const request = new sql.Request();
    request.input('id', sql.Int, interviewId);
    request.input('status', sql.NVarChar(50), status);
    request.input('remarks', sql.NVarChar(500), remarks.trim() || null);
    const result = await request.query(`
      SET XACT_ABORT ON;
      BEGIN TRANSACTION;

      DECLARE @UpdatedInterview TABLE (
        Id INT,
        CandidateId INT,
        Status NVARCHAR(50),
        Remarks NVARCHAR(500)
      );

      UPDATE ir
      SET Status = @status, Remarks = @remarks
      OUTPUT INSERTED.Id, INSERTED.CandidateId, INSERTED.Status, INSERTED.Remarks
        INTO @UpdatedInterview
      FROM InterviewRequests ir
      INNER JOIN InterviewSlots s ON s.Id = ir.SlotId
      WHERE ir.Id = @id AND s.SlotDate < CONVERT(date, GETDATE());

      IF NOT EXISTS (SELECT 1 FROM @UpdatedInterview)
      BEGIN
        ROLLBACK TRANSACTION;
        SELECT CAST(0 AS bit) AS Updated;
      END
      ELSE
      BEGIN
        UPDATE c
        SET Status = CASE
          WHEN EXISTS (
            SELECT 1
            FROM InterviewRequests activeIr
            INNER JOIN InterviewSlots activeSlot ON activeSlot.Id = activeIr.SlotId
            WHERE activeIr.CandidateId = c.Id
              AND activeIr.Status IN ('Confirmed', 'Scheduled')
              AND activeSlot.SlotDate >= CONVERT(date, GETDATE())
          ) THEN 'Interview scheduled'
          WHEN @status = 'Completed' THEN 'Interview completed'
          WHEN @status = 'Missed' THEN 'Interview missed'
          WHEN @status = 'No Show' THEN 'Interview no-show'
          WHEN @status = 'Cancelled' THEN 'Interview cancelled'
          WHEN @status = 'Rescheduled' THEN 'Interview rescheduled'
          ELSE 'Interview scheduled'
        END
        FROM Candidates c
        INNER JOIN @UpdatedInterview updated ON updated.CandidateId = c.Id;

        COMMIT TRANSACTION;

        SELECT CAST(1 AS bit) AS Updated, updated.Id, updated.CandidateId,
               updated.Status, updated.Remarks, c.Status AS CandidateStatus
        FROM @UpdatedInterview updated
        INNER JOIN Candidates c ON c.Id = updated.CandidateId;
      END
    `);

    if (!result.recordset[0]?.Updated) {
      return res.status(404).json({ message: 'Past interview not found.' });
    }

    const { Updated, CandidateStatus, ...interview } = result.recordset[0];
    res.json({ interview, candidateStatus: CandidateStatus });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/interviews/schedule', async (req, res) => {
  const { candidateId, interviewerId, date, time, durationMinutes = 30, meetingLink = '' } = req.body;

  if (!candidateId || !interviewerId || !date || !time) {
    return res.status(400).json({ message: 'Candidate, interviewer, date, and time are required.' });
  }

  const slotDate = new Date(`${date}T${time}:00`);
  if (Number.isNaN(slotDate.getTime())) {
    return res.status(400).json({ message: 'A valid interview date and time is required.' });
  }
  if (slotDate <= new Date()) {
    return res.status(400).json({ message: 'Interview date and time must be in the future.' });
  }

  try {
    if (!dbReady) return res.status(503).json({ message: 'Database is not connected' });

    const request = new sql.Request();
    request.input('candidateId', sql.Int, Number(candidateId));
    request.input('interviewerId', sql.Int, Number(interviewerId));
    request.input('slotDate', sql.DateTime, slotDate);
    request.input('durationMinutes', sql.Int, Number(durationMinutes) || 30);
    request.input('meetingLink', sql.NVarChar(500), meetingLink.trim() || null);

    const slotResult = await request.query(`
      INSERT INTO InterviewSlots (InterviewerId, SlotDate, DurationMinutes, Status, MeetingLink)
      OUTPUT INSERTED.Id
      VALUES (@interviewerId, @slotDate, @durationMinutes, 'Booked', @meetingLink)
    `);
    const slotId = slotResult.recordset[0].Id;

    const interviewRequest = new sql.Request();
    interviewRequest.input('candidateId', sql.Int, Number(candidateId));
    interviewRequest.input('interviewerId', sql.Int, Number(interviewerId));
    interviewRequest.input('slotId', sql.Int, slotId);
    await interviewRequest.query(`
      INSERT INTO InterviewRequests (CandidateId, InterviewerId, SlotId, Status, ConfirmedAt)
      VALUES (@candidateId, @interviewerId, @slotId, 'Confirmed', GETDATE())
    `);
    await updateCandidateStatusById(Number(candidateId), 'Interview scheduled');

    const detailsRequest = new sql.Request();
    detailsRequest.input('candidateId', sql.Int, Number(candidateId));
    detailsRequest.input('interviewerId', sql.Int, Number(interviewerId));
    const details = await detailsRequest.query(`
      SELECT
        (SELECT FirstName + ' ' + LastName FROM Candidates WHERE Id = @candidateId) AS CandidateName,
        (SELECT Email FROM Candidates WHERE Id = @candidateId) AS CandidateEmail,
        (SELECT Name FROM Interviewers WHERE Id = @interviewerId) AS InterviewerName,
        (SELECT Email FROM Interviewers WHERE Id = @interviewerId) AS InterviewerEmail
    `);
    const people = details.recordset[0];
    const formattedDate = slotDate.toLocaleString(undefined, {
      dateStyle: 'full',
      timeStyle: 'short'
    });

    let mailSent = false;
    let mailMessage = '';
    if (!mailer) {
      mailMessage = 'Interview scheduled, but email was not sent because SMTP is not configured.';
    } else if (!people.CandidateEmail || !people.InterviewerEmail) {
      mailMessage = 'Interview scheduled, but email was not sent because a candidate or interviewer email address is missing.';
    } else {
      const meeting = meetingLink.trim() ? `<p><strong>Meeting link:</strong> <a href="${meetingLink.trim()}">${meetingLink.trim()}</a></p>` : '';
      const subject = `Interview scheduled: ${people.CandidateName}`;
      const content = `
        <p>Hello,</p>
        <p>An interview has been scheduled.</p>
        <p><strong>Candidate:</strong> ${people.CandidateName}<br>
        <strong>Interviewer:</strong> ${people.InterviewerName}<br>
        <strong>Date and time:</strong> ${formattedDate}<br>
        <strong>Duration:</strong> ${Number(durationMinutes) || 30} minutes</p>
        ${meeting}
        <p>Regards,<br>${companyName}</p>
      `;
      try {
        await mailer.sendMail({
          from: process.env.SMTP_FROM || process.env.SMTP_USER,
          to: [people.CandidateEmail, people.InterviewerEmail].join(','),
          subject,
          html: content
        });
        mailSent = true;
      } catch (mailError) {
        console.error('Interview scheduled, but notification email delivery failed.', {
          code: mailError.code,
          responseCode: mailError.responseCode
        });
        mailMessage = 'Interview scheduled, but email could not be sent. Check SMTP credentials. For Gmail, use a Google App Password and restart the API.';
      }
    }

    res.status(201).json({
      message: mailSent ? 'Interview scheduled and emails sent.' : mailMessage,
      mailSent,
      interviewRequestId: slotId
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/voice/log', async (req, res) => {
  const { candidateId, interviewRequestId, transcript, outcome } = req.body;

  try {
    if (!dbReady) {
      return res.status(503).json({ message: 'Database is not connected' });
    }

    const request = new sql.Request();
    request.input('candidateId', sql.Int, candidateId);
    request.input('interviewRequestId', sql.Int, interviewRequestId || null);
    request.input('transcript', sql.NVarChar(sql.MAX), transcript || null);
    request.input('outcome', sql.NVarChar(100), outcome || null);

    const result = await request.query(`
      INSERT INTO VoiceCallLogs (CandidateId, InterviewRequestId, Transcript, Outcome)
      VALUES (@candidateId, @interviewRequestId, @transcript, @outcome)
    `);

    res.status(201).json({
      message: 'Voice log saved',
      affectedRows: result.rowsAffected[0]
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const port = process.env.PORT || 5000;
app.listen(port, () => {
  console.log(`API server running on http://localhost:${port}`);
});

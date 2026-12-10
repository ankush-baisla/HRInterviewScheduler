import { useEffect, useRef, useState } from 'react';
import axios from 'axios';

// const API_URL = 'http://localhost:5000/api';
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const candidateStatusGroups = [
  { label: 'New candidates', statuses: ['new'], color: 'new', hex: '#4389f5' },
  { label: 'Scheduled interviews', statuses: ['interview scheduled', 'scheduled interview', 'scheduled'], color: 'scheduled', hex: '#20b981' },
  { label: 'Past interview outcome', statuses: ['interview completed', 'interview missed', 'interview no-show', 'interview cancelled', 'interview rescheduled'], color: 'completed', hex: '#06b6d4' },
  { label: 'In progress', statuses: ['contacted', 'call in progress', 'available date requested', 'available date received', 'in progress'], color: 'progress', hex: '#f59e0b' },
  { label: 'Rejected / not matching', statuses: ['rejected', 'not matching requirement', 'not matching requirements', 'not a fit'], color: 'rejected', hex: '#ef6767' },
  { label: 'Call not picked up', statuses: ['call not answered', 'no response', 'not picked up', 'call not picked'], color: 'unanswered', hex: '#8b5cf6' }
];

const pastInterviewStatusOptions = ['Confirmed', 'Completed', 'Missed', 'No Show', 'Cancelled', 'Rescheduled'];

const experienceRanges = [
  { key: 'under-2', label: 'Under 2 years', min: 0, max: 2, color: '#4389f5' },
  { key: '2-to-5', label: '2 to <5 years', min: 2, max: 5, color: '#20b981' },
  { key: '5-to-10', label: '5 to <10 years', min: 5, max: 10, color: '#f59e0b' },
  { key: '10-plus', label: '10+ years', min: 10, max: Infinity, color: '#8b5cf6' },
  { key: 'unspecified', label: 'Not specified', min: null, max: null, color: '#94a3b8' }
];

const getExperienceRangeKey = (value) => {
  if (value === null || value === undefined || value === '') return 'unspecified';
  const years = Number(value);
  if (!Number.isFinite(years) || years < 0) return 'unspecified';
  return experienceRanges.find((range) => (
    range.min !== null && years >= range.min && years < range.max
  ))?.key || 'unspecified';
};

const getCandidateMonthKey = (dateValue) => {
  if (!dateValue) return '';
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

const formatDateForInput = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getTimeBasedGreeting = (date = new Date()) => {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};

const getLocalDateKey = (dateValue) => {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';
  return formatDateForInput(date);
};

const getQuickInterviewDates = () => {
  const today = new Date();
  today.setHours(12, 0, 0, 0);

  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  const nextWeek = new Date(today);
  nextWeek.setDate(today.getDate() + 7);

  return [
    { label: 'Today', date: formatDateForInput(today) },
    { label: 'Tomorrow', date: formatDateForInput(tomorrow) },
    { label: 'Next week', date: formatDateForInput(nextWeek) }
  ];
};

const formatDisplayDate = (dateValue) => {
  if (!dateValue) return 'Select a date';
  const date = new Date(`${dateValue}T12:00:00`);
  if (Number.isNaN(date.getTime())) return 'Select a date';
  return date.toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });
};

function InterviewDatePicker({ value, onChange, minDate, id = 'interview-date' }) {
  const [isOpen, setIsOpen] = useState(false);
  const [popoverPosition, setPopoverPosition] = useState(null);
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const initialDate = value ? new Date(`${value}T12:00:00`) : new Date();
    return new Date(initialDate.getFullYear(), initialDate.getMonth(), 1);
  });

  useEffect(() => {
    if (value) {
      const selectedDate = new Date(`${value}T12:00:00`);
      if (!Number.isNaN(selectedDate.getTime())) {
        setVisibleMonth(new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1));
      }
    }
  }, [value]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const updatePopoverPosition = () => {
      const trigger = triggerRef.current;
      const popover = popoverRef.current;
      if (!trigger || !popover) return;

      const triggerRect = trigger.getBoundingClientRect();
      const popoverRect = popover.getBoundingClientRect();
      const margin = 8;
      const belowSpace = window.innerHeight - triggerRect.bottom;
      const openAbove = belowSpace < popoverRect.height + margin
        && triggerRect.top > belowSpace;
      const top = openAbove
        ? Math.max(margin, triggerRect.top - popoverRect.height - margin)
        : Math.min(triggerRect.bottom + margin, window.innerHeight - popoverRect.height - margin);
      const left = Math.max(
        margin,
        Math.min(triggerRect.left, window.innerWidth - popoverRect.width - margin)
      );

      setPopoverPosition({ top, left });
    };

    updatePopoverPosition();
    window.addEventListener('resize', updatePopoverPosition);
    window.addEventListener('scroll', updatePopoverPosition, true);
    return () => {
      window.removeEventListener('resize', updatePopoverPosition);
      window.removeEventListener('scroll', updatePopoverPosition, true);
    };
  }, [isOpen, visibleMonth]);

  const firstDay = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
  const gridStart = new Date(firstDay);
  gridStart.setDate(firstDay.getDate() - firstDay.getDay());

  const calendarDays = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    return date;
  });

  const minimumDate = minDate ? new Date(`${minDate}T12:00:00`) : null;
  const minimumYear = minimumDate ? minimumDate.getFullYear() : new Date().getFullYear();
  const monthNames = Array.from({ length: 12 }, (_, month) => (
    new Date(2000, month, 1).toLocaleDateString(undefined, { month: 'long' })
  ));
  const years = Array.from({ length: 11 }, (_, yearOffset) => minimumYear + yearOffset);

  const moveMonth = (amount) => {
    setVisibleMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));
  };

  const previousMonthDisabled = minimumDate
    && (
      visibleMonth.getFullYear() < minimumDate.getFullYear()
      || (
        visibleMonth.getFullYear() === minimumDate.getFullYear()
        && visibleMonth.getMonth() <= minimumDate.getMonth()
      )
    );

  return (
    <div className="custom-date-picker">
      <button
        type="button"
        id={id}
        ref={triggerRef}
        className={`date-picker-trigger ${isOpen ? 'open' : ''}`}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((current) => !current)}
      >
        <span className="date-picker-icon" aria-hidden="true">▦</span>
        <span>{formatDisplayDate(value)}</span>
        <span className="date-picker-chevron" aria-hidden="true">⌄</span>
      </button>

      {isOpen && (
        <div
          ref={popoverRef}
          className="date-picker-popover"
          role="dialog"
          aria-label="Pick a date"
          style={{
            top: `${popoverPosition?.top || 0}px`,
            left: `${popoverPosition?.left || 0}px`,
            visibility: popoverPosition ? 'visible' : 'hidden'
          }}
        >
          <div className="date-picker-month">
            <button
              type="button"
              className="date-picker-arrow"
              aria-label="Previous month"
              disabled={previousMonthDisabled}
              onClick={() => moveMonth(-1)}
            >
              ‹
            </button>
            <div className="date-picker-selectors">
              <select
                aria-label="Select month"
                value={visibleMonth.getMonth()}
                onChange={(event) => setVisibleMonth((current) => new Date(
                  current.getFullYear(),
                  Number(event.target.value),
                  1
                ))}
              >
                {monthNames.map((month, index) => (
                  <option key={month} value={index}>{month}</option>
                ))}
              </select>
              <select
                aria-label="Select year"
                value={visibleMonth.getFullYear()}
                onChange={(event) => setVisibleMonth((current) => new Date(
                  Number(event.target.value),
                  current.getMonth(),
                  1
                ))}
              >
                {years.map((year) => <option key={year} value={year}>{year}</option>)}
              </select>
            </div>
            <button
              type="button"
              className="date-picker-arrow"
              aria-label="Next month"
              onClick={() => moveMonth(1)}
            >
              ›
            </button>
          </div>
          <div className="date-picker-weekdays" aria-hidden="true">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((weekday) => (
              <span key={weekday}>{weekday}</span>
            ))}
          </div>
          <div className="date-picker-grid">
            {calendarDays.map((date) => {
              const dateValue = formatDateForInput(date);
              const isOutsideMonth = date.getMonth() !== visibleMonth.getMonth();
              const isBeforeMinimum = minDate && dateValue < minDate;
              const isSelected = dateValue === value;

              return (
                <button
                  type="button"
                  key={dateValue}
                  className={[
                    'date-picker-day',
                    isOutsideMonth ? 'outside-month' : '',
                    isSelected ? 'selected' : ''
                  ].filter(Boolean).join(' ')}
                  disabled={isBeforeMinimum}
                  onClick={() => {
                    onChange(dateValue);
                    setIsOpen(false);
                  }}
                  aria-label={date.toLocaleDateString()}
                  aria-current={isSelected ? 'date' : undefined}
                >
                  {date.getDate()}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function InterviewTimePicker({ value, onChange, id = 'interview-time' }) {
  const [isOpen, setIsOpen] = useState(false);
  const [hourValue, setHourValue] = useState('09');
  const [minuteValue, setMinuteValue] = useState('00');
  const [period, setPeriod] = useState('AM');

  const openPicker = () => {
    if (value) {
      const [hour24, minute] = value.split(':').map(Number);
      setHourValue(String(hour24 % 12 || 12).padStart(2, '0'));
      setMinuteValue(String(minute).padStart(2, '0'));
      setPeriod(hour24 >= 12 ? 'PM' : 'AM');
    } else {
      const currentTime = new Date();
      const nextQuarter = Math.ceil(currentTime.getMinutes() / 15) * 15;
      const rounded = new Date(currentTime);
      rounded.setMinutes(nextQuarter, 0, 0);
      setHourValue(String(rounded.getHours() % 12 || 12).padStart(2, '0'));
      setMinuteValue(String(rounded.getMinutes()).padStart(2, '0'));
      setPeriod(rounded.getHours() >= 12 ? 'PM' : 'AM');
    }
    setIsOpen(true);
  };

  const saveTime = () => {
    const hour12 = Number(hourValue);
    const minute = Number(minuteValue);
    if (!isValidTime) return;

    const hour24 = (hour12 % 12) + (period === 'PM' ? 12 : 0);
    onChange(`${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
    setIsOpen(false);
  };

  const isValidTime = /^\d{1,2}$/.test(hourValue) && Number(hourValue) >= 1 && Number(hourValue) <= 12
    && /^\d{1,2}$/.test(minuteValue) && Number(minuteValue) >= 0 && Number(minuteValue) <= 59;

  let displayTime = 'Select a time';
  if (value) {
    const [hour24, minute] = value.split(':').map(Number);
    displayTime = `${String(hour24 % 12 || 12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${hour24 >= 12 ? 'PM' : 'AM'}`;
  }

  return (
    <>
      <button
        type="button"
        id={id}
        className="time-picker-trigger"
        aria-label={value ? `Selected time ${displayTime}. Change time` : 'Select interview time'}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={openPicker}
      >
        <span className="time-picker-icon" aria-hidden="true">◷</span>
        <span>{displayTime}</span>
      </button>
      {isOpen && (
        <div className="time-picker-overlay" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setIsOpen(false);
        }}>
          <section className="time-picker-dialog" role="dialog" aria-modal="true" aria-label="Select interview time">
            <h3>Enter time</h3>
            <div className="time-entry">
              <label className="time-entry-part">
                <span>Hour</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  aria-label="Hour"
                  maxLength="2"
                  value={hourValue}
                  onChange={(event) => setHourValue(event.target.value.replace(/\D/g, '').slice(0, 2))}
                  onBlur={() => {
                    const hour = Number(hourValue);
                    if (hourValue && hour >= 1 && hour <= 12) setHourValue(String(hour).padStart(2, '0'));
                  }}
                />
              </label>
              <span className="time-entry-colon" aria-hidden="true">:</span>
              <label className="time-entry-part">
                <span>Minute</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-label="Minute"
                  maxLength="2"
                  value={minuteValue}
                  onChange={(event) => setMinuteValue(event.target.value.replace(/\D/g, '').slice(0, 2))}
                  onBlur={() => {
                    const minute = Number(minuteValue);
                    if (minuteValue && minute >= 0 && minute <= 59) setMinuteValue(String(minute).padStart(2, '0'));
                  }}
                />
              </label>
              <div className="time-period-toggle" role="group" aria-label="AM or PM">
                {['AM', 'PM'].map((option) => (
                  <button
                    type="button"
                    key={option}
                    className={period === option ? 'selected' : ''}
                    aria-pressed={period === option}
                    onClick={() => setPeriod(option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
            <div className="time-picker-actions">
              <span className="time-picker-clock" aria-hidden="true">◷</span>
              <button type="button" className="time-picker-cancel" onClick={() => setIsOpen(false)}>Cancel</button>
              <button
                type="button"
                className="time-picker-save"
                disabled={!isValidTime}
                onClick={saveTime}
              >
                OK
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

const isCandidateInStatusGroup = (candidate, color) => {
  const normalizedStatus = (candidate.Status || '').trim().toLowerCase();
  const group = candidateStatusGroups.find((item) => item.color === color);
  if (group) return group.statuses.includes(normalizedStatus);
  return !candidateStatusGroups.some((item) => item.statuses.includes(normalizedStatus));
};

function App() {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem('hrVoiceUser'));
    } catch {
      return null;
    }
  });
  const [candidates, setCandidates] = useState([]);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    status: 'New',
    dateOfBirth: '',
    designation: '',
    address: '',
    yearsOfExperience: '',
    higherQualification: '',
    resumeFileName: '',
    resumeData: '',
    resumeContentType: ''
  });
  const [status, setStatus] = useState({ type: 'info', message: '' });
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [loginStatus, setLoginStatus] = useState({ type: 'info', message: '' });
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isLoginPasswordVisible, setIsLoginPasswordVisible] = useState(false);
  const [resetToken] = useState(() => new URLSearchParams(window.location.search).get('reset') || '');
  const [authView, setAuthView] = useState(() => resetToken ? 'reset' : 'login');
  const [registerForm, setRegisterForm] = useState({ name: '', email: '', password: '' });
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [isSavingCandidate, setIsSavingCandidate] = useState(false);
  const [isParsingResume, setIsParsingResume] = useState(false);
  const [deletingCandidateId, setDeletingCandidateId] = useState(null);
  const [editingCandidateId, setEditingCandidateId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [resumeSearchTerm, setResumeSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [selectedStatus, setSelectedStatus] = useState(null);
  const [selectedMonth, setSelectedMonth] = useState(null);
  const [selectedExperience, setSelectedExperience] = useState(null);
  const [voiceText, setVoiceText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceCandidate, setVoiceCandidate] = useState(null);
  const [voiceMessages, setVoiceMessages] = useState([]);
  const [voiceQuestionIndex, setVoiceQuestionIndex] = useState(-1);
  const [isInterviewActive, setIsInterviewActive] = useState(false);
  const [interviewers, setInterviewers] = useState([]);
  const [interviewList, setInterviewList] = useState([]);
  const [isLoadingInterviews, setIsLoadingInterviews] = useState(false);
  const [isSchedulingInterview, setIsSchedulingInterview] = useState(false);
  const [todayInterviews, setTodayInterviews] = useState([]);
  const [isDailyReminderOpen, setIsDailyReminderOpen] = useState(false);
  const [upcomingInterviewAlert, setUpcomingInterviewAlert] = useState(null);
  const firedInterviewReminderIdsRef = useRef(new Set());
  const [scheduledInterviewEdits, setScheduledInterviewEdits] = useState({});
  const [editingScheduledInterviewId, setEditingScheduledInterviewId] = useState(null);
  const [savingScheduledInterviewId, setSavingScheduledInterviewId] = useState(null);
  const [scheduledInterviewSaveStatus, setScheduledInterviewSaveStatus] = useState({ type: 'info', message: '' });
  const [pastInterviewEdits, setPastInterviewEdits] = useState({});
  const [editingPastInterviewId, setEditingPastInterviewId] = useState(null);
  const [savingPastInterviewId, setSavingPastInterviewId] = useState(null);
  const [pastInterviewSaveStatus, setPastInterviewSaveStatus] = useState({ type: 'info', message: '' });
  const speechRecognitionRef = useRef(null);
  const [scheduleForm, setScheduleForm] = useState({
    candidateId: '',
    interviewerId: '',
    date: '',
    time: '',
    durationMinutes: 30,
    meetingLink: ''
  });

  const emptyForm = {
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    status: 'New',
    dateOfBirth: '',
    designation: '',
    address: '',
    yearsOfExperience: '',
    higherQualification: '',
    resumeFileName: '',
    resumeData: '',
    resumeContentType: ''
  };

  const resetDashboardState = () => {
    window.speechSynthesis.cancel();
    speechRecognitionRef.current?.abort();
    speechRecognitionRef.current = null;
    setForm(emptyForm);
    setEditingCandidateId(null);
    setStatus({ type: 'info', message: '' });
    setVoiceCandidate(null);
    setVoiceMessages([]);
    setVoiceText('');
    setVoiceQuestionIndex(-1);
    setIsInterviewActive(false);
    setIsListening(false);
    setSearchTerm('');
    setResumeSearchTerm('');
    setActiveTab('overview');
    setSelectedStatus(null);
    setSelectedMonth(null);
    setSelectedExperience(null);
    setTodayInterviews([]);
    setIsDailyReminderOpen(false);
    setUpcomingInterviewAlert(null);
    firedInterviewReminderIdsRef.current.clear();
    setScheduledInterviewEdits({});
    setEditingScheduledInterviewId(null);
    setSavingScheduledInterviewId(null);
    setScheduledInterviewSaveStatus({ type: 'info', message: '' });
    setPastInterviewEdits({});
    setEditingPastInterviewId(null);
    setPastInterviewSaveStatus({ type: 'info', message: '' });
    setScheduleForm({ candidateId: '', interviewerId: '', date: '', time: '', durationMinutes: 30, meetingLink: '' });
  };

  const loadCandidates = async () => {
    setIsLoadingCandidates(true);
    try {
      const response = await axios.get(`${API_URL}/candidates`);
      setCandidates(response.data);
    } catch (error) {
      console.error('Error loading candidates:', error);
    } finally {
      setIsLoadingCandidates(false);
    }
  };

  const loadInterviewData = async ({ showTodayReminder = false } = {}) => {
    setIsLoadingInterviews(true);
    try {
      const [interviewersResponse, interviewsResponse] = await Promise.all([
        axios.get(`${API_URL}/interviewers`),
        axios.get(`${API_URL}/interviews`)
      ]);
      setInterviewers(interviewersResponse.data);
      setInterviewList(interviewsResponse.data);
      setPastInterviewEdits(Object.fromEntries(interviewsResponse.data.map((interview) => [
        interview.Id,
        {
          status: interview.Status,
          remarks: interview.Remarks || ''
        }
      ])));
      setEditingPastInterviewId(null);
      const todayKey = getLocalDateKey(new Date());
      const scheduledToday = interviewsResponse.data.filter(
        (interview) => getLocalDateKey(interview.SlotDate) === todayKey
      );
      setTodayInterviews(scheduledToday);
      if (showTodayReminder) setIsDailyReminderOpen(true);
    } catch (error) {
      console.error('Error loading interview data:', error);
    } finally {
      setIsLoadingInterviews(false);
    }
  };

  const switchTab = (tabId, options = {}) => {
    const preserveCandidateFilters = options.preserveCandidateFilters || false;
    const preserveForm = options.preserveForm || false;
    const preserveVoiceCandidate = tabId === 'voice-assistant' && activeTab === 'candidates';

    window.speechSynthesis.cancel();
    speechRecognitionRef.current?.abort();
    speechRecognitionRef.current = null;
    setIsInterviewActive(false);
    setIsListening(false);
    setVoiceMessages([]);
    setVoiceText('');
    setVoiceQuestionIndex(-1);
    if (!preserveVoiceCandidate) setVoiceCandidate(null);

    if (!preserveForm) {
      setForm(emptyForm);
      setEditingCandidateId(null);
    }
    setStatus({ type: 'info', message: '' });
    setScheduledInterviewEdits({});
    setEditingScheduledInterviewId(null);
    setScheduledInterviewSaveStatus({ type: 'info', message: '' });
    setScheduleForm({ candidateId: '', interviewerId: '', date: '', time: '', durationMinutes: 30, meetingLink: '' });
    setSearchTerm('');
    setResumeSearchTerm('');

    if (!preserveCandidateFilters) {
      setSelectedStatus(null);
      setSelectedMonth(null);
      setSelectedExperience(null);
    }

    setActiveTab(tabId);
    if (tabId === 'candidates' || tabId === 'resumes') loadCandidates();
    if (tabId === 'interviews' || tabId === 'past-interviews') loadInterviewData();
    if (tabId === 'overview') loadInterviewData().then(loadCandidates);
  };

  useEffect(() => {
    if (user) {
      loadInterviewData({ showTodayReminder: true }).then(loadCandidates);
    }
  }, [user]);

  useEffect(() => {
    if (!isDailyReminderOpen && !upcomingInterviewAlert) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        if (upcomingInterviewAlert) setUpcomingInterviewAlert(null);
        else setIsDailyReminderOpen(false);
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isDailyReminderOpen, upcomingInterviewAlert]);

  useEffect(() => {
    if (!user || upcomingInterviewAlert) return undefined;

    const checkUpcomingInterviews = () => {
      const now = new Date();
      const todayKey = getLocalDateKey(now);
      const reminderWindowMs = 5 * 60 * 1000;
      const nextInterview = interviewList
        .filter((interview) => {
          const status = (interview.Status || '').trim().toLowerCase();
          const startTime = new Date(interview.SlotDate);
          const timeUntilInterview = startTime.getTime() - now.getTime();
          return ['confirmed', 'scheduled'].includes(status)
            && getLocalDateKey(startTime) === todayKey
            && timeUntilInterview > 0
            && timeUntilInterview <= reminderWindowMs
            && !firedInterviewReminderIdsRef.current.has(interview.Id);
        })
        .sort((first, second) => new Date(first.SlotDate) - new Date(second.SlotDate))[0];

      if (nextInterview) {
        const timeUntilInterview = new Date(nextInterview.SlotDate).getTime() - now.getTime();
        firedInterviewReminderIdsRef.current.add(nextInterview.Id);
        setUpcomingInterviewAlert({
          ...nextInterview,
          reminderMinutes: Math.max(1, Math.ceil(timeUntilInterview / 60000))
        });
      }
    };

    checkUpcomingInterviews();
    const reminderInterval = window.setInterval(checkUpcomingInterviews, 15000);
    return () => window.clearInterval(reminderInterval);
  }, [user, interviewList, upcomingInterviewAlert]);

  const handleChange = (event) => {
    setForm({
      ...form,
      [event.target.name]: event.target.value
    });
  };

  const handleResumeUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) {
      return;
    }

    setIsParsingResume(true);
    setStatus({ type: 'info', message: 'Reading resume details...' });
    const uploadData = new FormData();
    uploadData.append('resume', file);

    try {
      const response = await axios.post(`${API_URL}/candidates/parse-resume`, uploadData);
      setForm({
        ...emptyForm,
        ...response.data.details,
        resumeFileName: response.data.fileName,
        resumeData: response.data.resumeData,
        resumeContentType: response.data.resumeContentType
      });
      setStatus({ type: 'success', message: 'Resume details extracted. Review them before saving.' });
    } catch (error) {
      setStatus({
        type: 'error',
        message: error.response?.data?.message || 'Resume could not be read.'
      });
    } finally {
      setIsParsingResume(false);
      event.target.value = '';
    }
  };

    const removeResumeDetails = () => {
      setForm(emptyForm);
      setEditingCandidateId(null);
      setStatus({ type: 'info', message: 'Resume and extracted candidate details removed.' });
    };

  const handleLoginChange = (event) => {
    setLoginForm({
      ...loginForm,
      [event.target.name]: event.target.value
    });
  };

  const handleLogin = async (event) => {
    event.preventDefault();
    setIsLoggingIn(true);
    setLoginStatus({ type: 'info', message: '' });

    try {
      const response = await axios.post(`${API_URL}/auth/login`, loginForm);
      sessionStorage.setItem('hrVoiceUser', JSON.stringify(response.data.user));
      setCandidates([]);
      resetDashboardState();
      setUser(response.data.user);
      setLoginForm({ email: '', password: '' });
      await loadCandidates();
    } catch (error) {
      setLoginStatus({
        type: 'error',
        message: error.response?.data?.message || 'Login failed. Please try again.'
      });
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleRegisterChange = (event) => {
    setRegisterForm({
      ...registerForm,
      [event.target.name]: event.target.value
    });
  };

  const handleRegister = async (event) => {
    event.preventDefault();
    setAuthBusy(true);
    setLoginStatus({ type: 'info', message: '' });

    try {
      const response = await axios.post(`${API_URL}/auth/register`, registerForm);
      sessionStorage.setItem('hrVoiceUser', JSON.stringify(response.data.user));
      setUser(response.data.user);
      setRegisterForm({ name: '', email: '', password: '' });
    } catch (error) {
      setLoginStatus({
        type: 'error',
        message: error.response?.data?.message || 'Could not create the account.'
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleForgotPassword = async (event) => {
    event.preventDefault();
    setAuthBusy(true);
    setLoginStatus({ type: 'info', message: '' });

    try {
      const response = await axios.post(`${API_URL}/auth/forgot-password`, { email: recoveryEmail });
      setLoginStatus({ type: 'success', message: response.data.message });
    } catch (error) {
      setLoginStatus({
        type: 'error',
        message: error.response?.data?.message || 'Recovery request could not be sent.'
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResetPassword = async (event) => {
    event.preventDefault();
    setAuthBusy(true);
    setLoginStatus({ type: 'info', message: '' });

    try {
      await axios.post(`${API_URL}/auth/reset-password`, { token: resetToken, password: resetPassword });
      setResetPassword('');
      setLoginStatus({ type: 'success', message: 'Password updated. You can now sign in.' });
      setAuthView('login');
      window.history.replaceState({}, '', window.location.pathname);
    } catch (error) {
      setLoginStatus({
        type: 'error',
        message: error.response?.data?.message || 'This reset link could not be used.'
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const showAuthView = (view) => {
    setAuthView(view);
    setLoginStatus({ type: 'info', message: '' });
  };

  const handleLogout = () => {
    sessionStorage.removeItem('hrVoiceUser');
    setUser(null);
    setCandidates([]);
    resetDashboardState();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    const requiredFields = ['firstName', 'lastName', 'phone'];
    const missingField = requiredFields.find((field) => !String(form[field] || '').trim());

    if (missingField) {
      setStatus({
        type: 'error',
        message: `Please fill in ${missingField.replace(/([A-Z])/g, ' $1').toLowerCase()}.`
      });
      return;
    }

    try {
      setIsSavingCandidate(true);
      const candidateData = {
        ...form,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        status: form.status
      };

      if (editingCandidateId) {
        await axios.put(`${API_URL}/candidates/${editingCandidateId}`, candidateData);
      } else {
        await axios.post(`${API_URL}/candidates`, candidateData);
      }

      setForm(emptyForm);
      setEditingCandidateId(null);
      setStatus({
        type: 'success',
        message: editingCandidateId ? 'Candidate updated successfully.' : 'Candidate saved successfully.'
      });
      loadCandidates();
    } catch (error) {
      console.error('Error creating candidate:', error);
      setStatus({
        type: 'error',
        message: error.response?.data?.message || 'Save failed. Please start SQL Server and make sure the database is running.'
      });
    } finally {
      setIsSavingCandidate(false);
    }
  };

  const handleScheduleChange = (event) => {
    setScheduleForm((current) => ({
      ...current,
      [event.target.name]: event.target.value
    }));
  };

  const handleScheduleInterview = async (event) => {
    event.preventDefault();
    setStatus({ type: 'info', message: '' });

    if (!scheduleForm.candidateId || !scheduleForm.interviewerId || !scheduleForm.date || !scheduleForm.time) {
      setStatus({ type: 'error', message: 'Select a candidate and interviewer, then enter the date and time.' });
      return;
    }

    try {
      setIsSchedulingInterview(true);
      const response = await axios.post(`${API_URL}/interviews/schedule`, scheduleForm);
      setStatus({ type: response.data.mailSent ? 'success' : 'warning', message: response.data.message });
      setScheduleForm({ candidateId: '', interviewerId: '', date: '', time: '', durationMinutes: 30, meetingLink: '' });
      await Promise.all([loadCandidates(), loadInterviewData()]);
    } catch (error) {
      setStatus({
        type: 'error',
        message: error.response?.data?.message || error.response?.data?.error || 'Interview could not be scheduled.'
      });
    } finally {
      setIsSchedulingInterview(false);
    }
  };

  const startEditingScheduledInterview = (interview) => {
    const slotDate = new Date(interview.SlotDate);
    setScheduledInterviewEdits((current) => ({
      ...current,
      [interview.Id]: {
        date: formatDateForInput(slotDate),
        time: `${String(slotDate.getHours()).padStart(2, '0')}:${String(slotDate.getMinutes()).padStart(2, '0')}`
      }
    }));
    setEditingScheduledInterviewId(interview.Id);
    setScheduledInterviewSaveStatus({ type: 'info', message: '' });
  };

  const cancelEditingScheduledInterview = (interview) => {
    setScheduledInterviewEdits((current) => {
      const next = { ...current };
      delete next[interview.Id];
      return next;
    });
    setEditingScheduledInterviewId(null);
    setScheduledInterviewSaveStatus({ type: 'info', message: '' });
  };

  const handleScheduledInterviewEditChange = (interviewId, field, value) => {
    setScheduledInterviewEdits((current) => ({
      ...current,
      [interviewId]: {
        ...current[interviewId],
        [field]: value
      }
    }));
  };

  const handleSaveScheduledInterview = async (interviewId) => {
    const changes = scheduledInterviewEdits[interviewId];
    if (!changes?.date || !changes?.time) {
      setScheduledInterviewSaveStatus({ type: 'error', message: 'Select a date and time before saving.' });
      return;
    }

    setSavingScheduledInterviewId(interviewId);
    setScheduledInterviewSaveStatus({ type: 'info', message: '' });
    try {
      const response = await axios.put(`${API_URL}/interviews/${interviewId}/schedule`, changes);
      setInterviewList((current) => current.map((interview) => (
        interview.Id === interviewId
          ? { ...interview, ...response.data.interview }
          : interview
      )));
      setEditingScheduledInterviewId(null);
      setScheduledInterviewSaveStatus({
        type: response.data.mailSent ? 'success' : 'warning',
        message: response.data.message
      });
    } catch (error) {
      setScheduledInterviewSaveStatus({
        type: 'error',
        message: error.response?.data?.message || 'Interview date and time could not be updated.'
      });
    } finally {
      setSavingScheduledInterviewId(null);
    }
  };

  const handlePastInterviewEditChange = (interviewId, field, value) => {
    setPastInterviewEdits((current) => ({
      ...current,
      [interviewId]: {
        ...current[interviewId],
        [field]: value
      }
    }));
  };

  const startEditingPastInterview = (interview) => {
    setPastInterviewEdits((current) => ({
      ...current,
      [interview.Id]: {
        status: interview.Status,
        remarks: interview.Remarks || ''
      }
    }));
    setEditingPastInterviewId(interview.Id);
    setPastInterviewSaveStatus({ type: 'info', message: '' });
  };

  const cancelEditingPastInterview = (interview) => {
    setPastInterviewEdits((current) => ({
      ...current,
      [interview.Id]: {
        status: interview.Status,
        remarks: interview.Remarks || ''
      }
    }));
    setEditingPastInterviewId(null);
    setPastInterviewSaveStatus({ type: 'info', message: '' });
  };

  const handleSavePastInterview = async (interviewId) => {
    const changes = pastInterviewEdits[interviewId];
    if (!changes) return;

    setSavingPastInterviewId(interviewId);
    setPastInterviewSaveStatus({ type: 'info', message: '' });
    try {
      const response = await axios.put(`${API_URL}/interviews/${interviewId}`, changes);
      setInterviewList((current) => current.map((interview) => (
        interview.Id === interviewId
          ? { ...interview, ...response.data.interview }
          : interview
      )));
      setCandidates((current) => current.map((candidate) => (
        candidate.Id === response.data.interview.CandidateId
          ? { ...candidate, Status: response.data.candidateStatus }
          : candidate
      )));
      setPastInterviewEdits((current) => ({
        ...current,
        [interviewId]: {
          status: response.data.interview.Status,
          remarks: response.data.interview.Remarks || ''
        }
      }));
      setEditingPastInterviewId(null);
      setPastInterviewSaveStatus({ type: 'success', message: 'Past interview updated.' });
    } catch (error) {
      setPastInterviewSaveStatus({
        type: 'error',
        message: error.response?.data?.message || 'Past interview could not be updated.'
      });
    } finally {
      setSavingPastInterviewId(null);
    }
  };

  const startEditing = (candidate) => {
    setEditingCandidateId(candidate.Id);
    setForm({
      firstName: candidate.FirstName,
      lastName: candidate.LastName,
      phone: candidate.Phone,
      email: candidate.Email || '',
      status: candidate.Status || 'New',
      dateOfBirth: candidate.DateOfBirth ? String(candidate.DateOfBirth).slice(0, 10) : '',
      designation: candidate.Designation || '',
      address: candidate.Address || '',
      yearsOfExperience: candidate.YearsOfExperience || '',
      higherQualification: candidate.HigherQualification || '',
      resumeFileName: candidate.ResumeFileName || ''
    });
    switchTab('add-candidate', { preserveForm: true });
    setStatus({ type: 'info', message: `Editing ${candidate.FirstName} ${candidate.LastName}.` });
  };

  const cancelEditing = () => {
    setEditingCandidateId(null);
    setForm(emptyForm);
    setStatus({ type: 'info', message: '' });
  };

  const deleteCandidate = async (candidate) => {
    if (!window.confirm(`Delete ${candidate.FirstName} ${candidate.LastName}?`)) {
      return;
    }

    try {
      setDeletingCandidateId(candidate.Id);
      await axios.delete(`${API_URL}/candidates/${candidate.Id}`);
      setStatus({ type: 'success', message: 'Candidate deleted successfully.' });
      loadCandidates();
    } catch (error) {
      setStatus({
        type: 'error',
        message: error.response?.data?.message || 'Candidate could not be deleted.'
      });
    } finally {
      setDeletingCandidateId(null);
    }
  };

  const voiceQuestions = [
    'How many years of professional experience do you have?',
    'What is your primary area of experience: Backend Development, Frontend Development, Full Stack Development, or QA Engineering?',
    'What is your current location?',
    'Are you comfortable relocating if the position requires it?',
    'What is your current CTC?',
    'What are your expected salary expectations?',
    'Which date and time would you be available for the interview?'
  ];

  const updateCandidateStatus = async (candidate, nextStatus) => {
    await axios.put(`${API_URL}/candidates/${candidate.Id}`, {
      firstName: candidate.FirstName,
      lastName: candidate.LastName,
      phone: candidate.Phone,
      email: candidate.Email || '',
      status: nextStatus,
      dateOfBirth: candidate.DateOfBirth || '',
      designation: candidate.Designation || '',
      address: candidate.Address || '',
      yearsOfExperience: candidate.YearsOfExperience || '',
      higherQualification: candidate.HigherQualification || ''
    });
    setCandidates((currentCandidates) => currentCandidates.map((item) => (
      item.Id === candidate.Id ? { ...item, Status: nextStatus } : item
    )));
  };

  const filteredCandidates = candidates.filter((candidate) => {
    const isInterviewCompleted = (candidate.Status || '').trim().toLowerCase() === 'interview completed';
    const searchableText = [
      candidate.FirstName,
      candidate.LastName,
      candidate.Phone,
      candidate.Email,
      candidate.Status
    ].join(' ').toLowerCase();

    const matchesSearch = searchableText.includes(searchTerm.toLowerCase().trim());
    const matchesStatus = !selectedStatus || isCandidateInStatusGroup(candidate, selectedStatus);
    const matchesMonth = !selectedMonth || getCandidateMonthKey(candidate.CreatedAt) === selectedMonth;
    const matchesExperience = !selectedExperience || getExperienceRangeKey(candidate.YearsOfExperience) === selectedExperience;
    return !isInterviewCompleted && matchesSearch && matchesStatus && matchesMonth && matchesExperience;
  });
  const filteredResumeCandidates = candidates.filter((candidate) => {
    const searchableText = [
      candidate.FirstName,
      candidate.LastName,
      candidate.Phone,
      candidate.Email,
      candidate.Designation,
      candidate.Address,
      candidate.ResumeFileName
    ].join(' ').toLowerCase();
    return searchableText.includes(resumeSearchTerm.toLowerCase().trim());
  });

  const candidateStatusCounts = candidateStatusGroups.map((group) => {
    const matchingCandidates = candidates.filter((candidate) => (
      group.statuses.includes((candidate.Status || '').trim().toLowerCase())
    ));
    return {
      ...group,
      count: matchingCandidates.length
    };
  });
  const otherStatusCount = candidates.filter((candidate) => (
    !candidateStatusGroups.some((group) => group.statuses.includes((candidate.Status || '').trim().toLowerCase()))
  )).length;
  if (otherStatusCount > 0) {
    candidateStatusCounts.push({
      label: 'Other statuses',
      count: otherStatusCount,
      color: 'other',
      hex: '#94a3b8'
    });
  }
  const statusTotal = candidateStatusCounts.reduce((total, group) => total + group.count, 0);
  const donutCircumference = 2 * Math.PI * 44;
  let donutOffset = 0;
  const donutSegments = candidateStatusCounts.map((group) => {
    const segmentLength = statusTotal ? (group.count / statusTotal) * donutCircumference : 0;
    const segment = {
      ...group,
      dashArray: `${segmentLength} ${donutCircumference - segmentLength}`,
      dashOffset: -donutOffset
    };
    donutOffset += segmentLength;
    return segment;
  });
  const currentDate = new Date();
  const monthlyCandidateCounts = Array.from({ length: 6 }, (_, index) => {
    const monthDate = new Date(currentDate.getFullYear(), currentDate.getMonth() - 5 + index, 1);
    const monthKey = getCandidateMonthKey(monthDate);
    const count = candidates.filter((candidate) => {
      return getCandidateMonthKey(candidate.CreatedAt) === monthKey;
    }).length;
    return {
      key: monthKey,
      label: monthDate.toLocaleString('en', { month: 'short' }),
      count
    };
  });
  const maxMonthlyCount = Math.max(1, ...monthlyCandidateCounts.map((month) => month.count));
  const monthlyLinePoints = monthlyCandidateCounts.map((month, index) => {
    const x = 40 + (index * 560) / (monthlyCandidateCounts.length - 1);
    const y = 150 - (month.count / maxMonthlyCount) * 112;
    return { ...month, x, y };
  });
  const maxStatusCount = Math.max(1, ...candidateStatusCounts.map((group) => group.count));
  const candidateExperienceCounts = experienceRanges.map((range) => ({
    ...range,
    count: candidates.filter((candidate) => (
      getExperienceRangeKey(candidate.YearsOfExperience) === range.key
    )).length
  }));
  const maxExperienceCount = Math.max(1, ...candidateExperienceCounts.map((range) => range.count));
  const totalCandidates = candidates.length;
  const todayDateKey = getLocalDateKey(new Date());
  const scheduledInterviewList = interviewList.filter(
    (interview) => (
      getLocalDateKey(interview.SlotDate) >= todayDateKey
      && ['confirmed', 'scheduled'].includes(String(interview.Status || '').trim().toLowerCase())
    )
  );
  const pastInterviews = interviewList.filter(
    (interview) => getLocalDateKey(interview.SlotDate) < todayDateKey
  );
  const scheduledInterviews = new Set(
    scheduledInterviewList.map((interview) => interview.CandidateId)
  ).size;
  const canEditPastInterviews = ['hr', 'admin'].includes(String(user?.role || '').trim().toLowerCase());
  const activeStatusGroup = selectedStatus === 'other'
    ? 'Other statuses'
    : candidateStatusGroups.find((group) => group.color === selectedStatus)?.label;
  const activeExperienceGroup = experienceRanges.find((range) => range.key === selectedExperience)?.label;
  const handleStatusChartClick = (color) => {
    if (color === 'completed') {
      switchTab('past-interviews');
      return;
    }
    setSelectedStatus(color);
    setSelectedMonth(null);
    setSelectedExperience(null);
    switchTab('candidates', { preserveCandidateFilters: true });
  };
  const showScheduledInterviews = () => {
    switchTab('interviews');
  };
  const handleMonthChartClick = (monthKey) => {
    setSelectedStatus(null);
    setSelectedMonth(monthKey);
    setSelectedExperience(null);
    switchTab('candidates', { preserveCandidateFilters: true });
  };
  const handleExperienceChartClick = (rangeKey) => {
    setSelectedStatus(null);
    setSelectedMonth(null);
    setSelectedExperience(rangeKey);
    switchTab('candidates', { preserveCandidateFilters: true });
  };

  const speak = (text, onEnd) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.onend = () => onEnd?.();
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  };

  const listenForAnswer = (candidate, questionIndex) => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setVoiceMessages((messages) => [...messages, { speaker: 'System', text: 'Speech recognition is not supported in this browser.' }]);
      setIsInterviewActive(false);
      return;
    }

    const recognition = new SpeechRecognition();
    speechRecognitionRef.current = recognition;
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsListening(true);
      setVoiceText('Listening for the candidate...');
    };
    recognition.onend = () => {
      if (speechRecognitionRef.current === recognition) {
        speechRecognitionRef.current = null;
      }
      setIsListening(false);
    };

    recognition.onerror = async (event) => {
      if (event.error === 'no-speech') {
        await updateCandidateStatus(candidate, questionIndex === 0 ? 'Call not answered' : 'No response');
        setVoiceMessages((messages) => [...messages, { speaker: 'System', text: 'No response captured from the candidate.' }]);
      }
      setIsInterviewActive(false);
    };

    recognition.onresult = async (event) => {
      const transcript = event.results[0][0].transcript;
      setVoiceText(transcript);
      setVoiceMessages((messages) => [...messages, { speaker: 'Candidate', text: transcript }]);

      try {
        await axios.post(`${API_URL}/voice/log`, {
          candidateId: candidate.Id,
          interviewRequestId: null,
          transcript,
          outcome: questionIndex === voiceQuestions.length - 1 && /yes|sure|okay|works/i.test(transcript)
            ? 'Interview scheduled'
            : 'Interview in progress'
        });
      } catch (error) {
        console.error('Error saving voice log:', error);
      }

      handleVoiceAnswer(candidate, questionIndex, transcript);
    };

    recognition.start();
  };

  const handleVoiceAnswer = async (candidate, questionIndex, transcript) => {
    const answer = transcript.toLowerCase();

    if (questionIndex === 0 && !/yes|sure|okay|fine|good/i.test(answer)) {
      await updateCandidateStatus(candidate, 'Available date requested');
      setVoiceMessages((messages) => [...messages, { speaker: 'HR Assistant', text: 'No problem. Please tell me the date and time when you would be available.' }]);
      speak('No problem. Please tell me the date and time when you would be available.', () => listenForAnswer(candidate, -1));
      setVoiceQuestionIndex(-1);
      return;
    }

    if (questionIndex === -1) {
      let callbackMessage = `Thank you. I have noted ${transcript} as your availability. HR will follow up with the interview details.`;
      try {
        const response = await axios.post(`${API_URL}/candidates/${candidate.Id}/availability`, { transcript });
        await updateCandidateStatus(candidate, 'Available date received');
        callbackMessage = response.data.formattedDate
          ? `Thank you. I have noted your availability as ${response.data.formattedDate}. HR will follow up with the interview details.`
          : `Thank you. I have noted ${transcript} as your availability. HR will follow up with the interview details.`;
      } catch (error) {
        await updateCandidateStatus(candidate, 'Available date received');
        console.error('Error saving candidate availability:', error);
      }
      setVoiceMessages((messages) => [...messages, { speaker: 'HR Assistant', text: callbackMessage }]);
      speak(callbackMessage);
      setIsInterviewActive(false);
      return;
    }

    if (questionIndex === voiceQuestions.length - 1) {
      let closingMessage = `Thank you. I have noted ${transcript} as your availability. HR will follow up with the interview details.`;
      try {
        const response = await axios.post(`${API_URL}/candidates/${candidate.Id}/availability`, { transcript });
        await updateCandidateStatus(candidate, 'Available date received');
        closingMessage = response.data.formattedDate
          ? `Thank you. I have noted your availability as ${response.data.formattedDate}. HR will follow up with the interview details.`
          : `Thank you. I have noted ${transcript} as your availability. HR will follow up with the interview details.`;
      } catch (error) {
        await updateCandidateStatus(candidate, 'Available date received');
        console.error('Error saving candidate availability:', error);
      }
      setVoiceMessages((messages) => [...messages, { speaker: 'HR Assistant', text: closingMessage }]);
      speak(closingMessage);
      setIsInterviewActive(false);
      return;
    }

    const nextIndex = questionIndex + 1;
    setVoiceQuestionIndex(nextIndex);
    setVoiceMessages((messages) => [...messages, { speaker: 'HR Assistant', text: voiceQuestions[nextIndex] }]);
    speak(voiceQuestions[nextIndex], () => listenForAnswer(candidate, nextIndex));
  };

  const startVoiceInterview = async (candidate) => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setVoiceMessages([{ speaker: 'System', text: 'Speech recognition is not supported in this browser.' }]);
      setVoiceCandidate(candidate);
      return;
    }

    setVoiceCandidate(candidate);
    setVoiceMessages([]);
    setVoiceText('');
    setVoiceQuestionIndex(0);
    setIsInterviewActive(true);
    await updateCandidateStatus(candidate, 'Call in progress');

    const greeting = `Hi ${candidate.FirstName}, this is ${user.name} from ${user.company || 'HR Voice Scheduler'} calling regarding your ${candidate.Designation || 'job'} application. Is this a good time to talk for a couple of minutes?`;
    setVoiceMessages([{ speaker: 'HR Assistant', text: greeting }]);
    speak(greeting, () => listenForAnswer(candidate, 0));
  };

  const stopVoiceInterview = () => {
    window.speechSynthesis.cancel();
    speechRecognitionRef.current?.abort();
    speechRecognitionRef.current = null;
    setIsInterviewActive(false);
    setIsListening(false);
  };

  const callCandidatePhone = async () => {
    if (!voiceCandidate?.Phone) {
      return;
    }

    try {
      const response = await axios.post(`${API_URL}/voice/call`, { candidateId: voiceCandidate.Id });
      setVoiceMessages((messages) => [...messages, { speaker: 'System', text: response.data.message }]);
      setStatus({ type: 'success', message: `Mobile assistant call started for ${voiceCandidate.FirstName}.` });
    } catch (error) {
      setStatus({ type: 'error', message: error.response?.data?.message || 'Mobile call could not be started.' });
    }
  };

  if (!user) {
    return (
      <main className="login-shell">
        {(isLoggingIn || authBusy) && (
          <div className="loading-overlay" role="status" aria-live="polite">
            <div className="loading-card">
              <span className="loading-spinner" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <strong>{authView === 'register' ? 'Creating your workspace' : authView === 'forgot' ? 'Preparing recovery' : 'Opening your workspace'}</strong>
              <span>Connecting securely to HR records</span>
              <span className="loading-progress"><span /></span>
            </div>
          </div>
        )}
        <section className="login-visual">
          <div className="brand-mark">HV</div>
          <p className="eyebrow">HR operations workspace</p>
          <h1>Make every candidate conversation count.</h1>
          <p className="login-intro">
            A focused command center for candidate records, interview scheduling, and voice follow-up.
          </p>
          <figure className="login-image-frame">
            <img
              src="https://images.unsplash.com/photo-1556761175-b413da4baf72?auto=format&fit=crop&w=1200&q=85"
              alt="HR team collaborating around a table"
            />
            <figcaption><span />People-first hiring</figcaption>
          </figure>
          <div className="login-stat-row">
            <div><strong>01</strong><span>Candidate intelligence</span></div>
            <div><strong>24/7</strong><span>Voice-ready workflows</span></div>
          </div>
        </section>

        <section className="login-panel">
          <div className="login-panel-top">
            <span className="panel-logo">HV</span>
            <span className="secure-pill"><span className="secure-dot" />Private workspace</span>
          </div>
          {authView === 'login' && (
            <>
              <div className="login-panel-header">
                <p className="eyebrow">Secure access</p>
                <h2>Welcome back</h2>
                <p>Sign in to your HR dashboard.</p>
              </div>
              <form className="login-form" onSubmit={handleLogin}>
                <label htmlFor="login-email">Work email</label>
                <input id="login-email" type="email" name="email" value={loginForm.email} onChange={handleLoginChange} placeholder="you@company.com" autoComplete="email" required />
                <div className="password-label-row">
                  <label htmlFor="login-password">Password</label>
                  <button type="button" className="text-button" onClick={() => showAuthView('forgot')}>Forgot password?</button>
                </div>
                <div className="password-input-wrap">
                  <svg className="password-lock-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="4.5" y="10" width="15" height="11" rx="2" />
                    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                  </svg>
                  <input id="login-password" type={isLoginPasswordVisible ? 'text' : 'password'} name="password" value={loginForm.password} onChange={handleLoginChange} placeholder="Enter your password" autoComplete="current-password" required />
                  <button
                    type="button"
                    className="password-visibility-button"
                    aria-label={isLoginPasswordVisible ? 'Hide password' : 'Show password'}
                    aria-pressed={isLoginPasswordVisible}
                    onClick={() => setIsLoginPasswordVisible((visible) => !visible)}
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
                      <circle cx="12" cy="12" r="2.5" />
                      {isLoginPasswordVisible && <path d="m3 3 18 18" />}
                    </svg>
                  </button>
                </div>
                <button type="submit" disabled={isLoggingIn}>
                  {isLoggingIn ? 'Signing in...' : 'Enter dashboard'}
                  <span aria-hidden="true">-&gt;</span>
                </button>
                {loginStatus.message && <p className={`status-message ${loginStatus.type}`}>{loginStatus.message}</p>}
              </form>
              <p className="auth-switch">New to the workspace? <button type="button" className="text-button" onClick={() => showAuthView('register')}>Create an HR account</button></p>
              <p className="login-footer">Your access is verified against the HR database.</p>
            </>
          )}

          {authView === 'register' && (
            <>
              <div className="login-panel-header">
                <p className="eyebrow">New team member</p>
                <h2>Create account</h2>
                <p>Set up your secure HR workspace access.</p>
              </div>
              <form className="login-form" onSubmit={handleRegister}>
                <label htmlFor="register-name">Full name</label>
                <input id="register-name" type="text" name="name" value={registerForm.name} onChange={handleRegisterChange} placeholder="Your name" autoComplete="name" required />
                <label htmlFor="register-email">Work email</label>
                <input id="register-email" type="email" name="email" value={registerForm.email} onChange={handleRegisterChange} placeholder="you@company.com" autoComplete="email" required />
                <label htmlFor="register-password">Password</label>
                <input id="register-password" type="password" name="password" value={registerForm.password} onChange={handleRegisterChange} placeholder="At least 8 characters" autoComplete="new-password" minLength="8" required />
                <button type="submit" disabled={authBusy}>{authBusy ? 'Creating account...' : 'Create HR account'}<span aria-hidden="true">-&gt;</span></button>
                {loginStatus.message && <p className={`status-message ${loginStatus.type}`}>{loginStatus.message}</p>}
              </form>
              <p className="auth-switch"><button type="button" className="text-button" onClick={() => showAuthView('login')}>&lt;- Back to sign in</button></p>
            </>
          )}

          {authView === 'forgot' && (
            <>
              <div className="login-panel-header">
                <p className="eyebrow">Account recovery</p>
                <h2>Find your way back</h2>
                <p>Enter your work email and your HR administrator will share the next recovery step.</p>
              </div>
              <form className="login-form" onSubmit={handleForgotPassword}>
                <label htmlFor="recovery-email">Work email</label>
                <input id="recovery-email" type="email" value={recoveryEmail} onChange={(event) => setRecoveryEmail(event.target.value)} placeholder="you@company.com" autoComplete="email" required />
                <button type="submit" disabled={authBusy}>{authBusy ? 'Sending request...' : 'Request recovery'}<span aria-hidden="true">-&gt;</span></button>
                {loginStatus.message && <p className={`status-message ${loginStatus.type}`}>{loginStatus.message}</p>}
              </form>
              <p className="auth-switch"><button type="button" className="text-button" onClick={() => showAuthView('login')}>&lt;- Back to sign in</button></p>
            </>
          )}

          {authView === 'reset' && (
            <>
              <div className="login-panel-header">
                <p className="eyebrow">Secure recovery</p>
                <h2>Choose a new password</h2>
                <p>Use at least 8 characters to protect your HR workspace.</p>
              </div>
              <form className="login-form" onSubmit={handleResetPassword}>
                <label htmlFor="reset-password">New password</label>
                <input id="reset-password" type="password" value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} placeholder="At least 8 characters" autoComplete="new-password" minLength="8" required />
                <button type="submit" disabled={authBusy}>{authBusy ? 'Updating password...' : 'Update password'}<span aria-hidden="true">-&gt;</span></button>
                {loginStatus.message && <p className={`status-message ${loginStatus.type}`}>{loginStatus.message}</p>}
              </form>
            </>
          )}
        </section>
      </main>
    );
  }

  return (
    <div className={`app-shell ${activeTab === 'overview' ? 'overview-shell' : ''}`}>
      <header className="topbar">
        <div>
          <p className="eyebrow">HR system</p>
          <h1>Voice Interview Scheduler</h1>
        </div>
        <div className="user-menu">
          <div>
            <strong>{user.name}</strong>
            <span>{user.role}</span>
          </div>
          <button type="button" className="secondary-button" onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      <div className="dashboard-layout">
      <nav className="dashboard-tabs" role="tablist" aria-label="HR dashboard sections">
        {[
          { id: 'overview', label: 'Overview' },
          { id: 'add-candidate', label: 'Add Candidate' },
          { id: 'voice-assistant', label: 'Voice Assistant' },
          { id: 'interviews', label: 'Interviews' },
          { id: 'past-interviews', label: 'Past Interviews' },
          { id: 'candidates', label: 'Candidate List' },
          { id: 'resumes', label: 'Resumes' }
        ].map((tab) => (
          <button
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={activeTab === tab.id}
            aria-controls={`panel-${tab.id}`}
            className={`dashboard-tab ${activeTab === tab.id ? 'active' : ''}`}
            key={tab.id}
            onClick={() => switchTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div className="dashboard-main">
      {activeTab === 'overview' && (
      <section className="analytics-dashboard" id="panel-overview" role="tabpanel" aria-labelledby="tab-overview">
        <div className="analytics-heading">
          <div>
            <p className="analytics-eyebrow">Welcome back, {user.name}</p>
            <h2 id="analytics-heading">Hiring Overview</h2>
            <p className="analytics-subtitle">Your candidate pipeline at a glance.</p>
          </div>
          <button type="button" className="analytics-add-button" onClick={() => switchTab('add-candidate')}>
            <span aria-hidden="true">+</span> Add candidate
          </button>
        </div>

        <div className="analytics-top-grid">
          <button type="button" className="analytics-card analytics-stat-card analytics-card-button" onClick={() => handleStatusChartClick(null)}>
            <p className="analytics-card-title">Total Candidates</p>
            <strong className="analytics-stat-value">{totalCandidates}</strong>
            <span className="analytics-card-note">All saved candidate records</span>
          </button>

          <article className="analytics-card analytics-donut-card">
            <div>
              <p className="analytics-card-title">Candidate Status</p>
              <div className="analytics-legend">
                {candidateStatusCounts.map((group) => (
                  <button
                    type="button"
                    className="analytics-legend-item analytics-chart-button"
                    key={group.color}
                    onClick={() => handleStatusChartClick(group.color)}
                    aria-label={group.color === 'completed'
                      ? `Show ${group.count} ${group.label.toLowerCase()}`
                      : `Show ${group.count} ${group.label.toLowerCase()} in candidate list`}
                  >
                    <span style={{ backgroundColor: group.hex }} />
                    <span>{group.label}</span>
                    <strong>{group.count}</strong>
                  </button>
                ))}
              </div>
            </div>
            <div className="analytics-donut" aria-label={`Candidate status distribution across ${totalCandidates} candidates`}>
              <svg viewBox="0 0 120 120" role="group" aria-label="Select a status to see matching candidates">
                <circle cx="60" cy="60" r="44" className="analytics-donut-track" />
                {donutSegments.map((group) => group.count > 0 && (
                  <circle
                    key={group.color}
                    cx="60"
                    cy="60"
                    r="44"
                    fill="none"
                    stroke={group.hex}
                    strokeWidth="16"
                    strokeDasharray={group.dashArray}
                    strokeDashoffset={group.dashOffset}
                    transform="rotate(-90 60 60)"
                    className="analytics-donut-segment"
                    role="button"
                    tabIndex="0"
                    aria-label={`Show ${group.count} ${group.label.toLowerCase()}`}
                    onClick={() => handleStatusChartClick(group.color)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        handleStatusChartClick(group.color);
                      }
                    }}
                  />
                ))}
              </svg>
              <div className="analytics-donut-center">
                <span>Total</span>
                <strong>{totalCandidates}</strong>
              </div>
            </div>
          </article>

          <button
            type="button"
            className="analytics-card analytics-stat-card analytics-card-button"
            onClick={showScheduledInterviews}
            aria-label={`View ${scheduledInterviews} scheduled interviews`}
          >
            <p className="analytics-card-title">Scheduled Interviews</p>
            <strong className="analytics-stat-value">{scheduledInterviews}</strong>
            <span className="analytics-card-note">Candidates with an interview scheduled</span>
          </button>
        </div>

        <div className="analytics-bottom-grid">
          <article className="analytics-card analytics-line-card">
            <div className="analytics-card-heading">
              <div>
                <p className="analytics-card-title">Candidate Activity</p>
                <span className="analytics-card-note">New candidate records by month</span>
              </div>
              <span className="analytics-period">Last 6 months</span>
            </div>
            <svg className="analytics-line-chart" viewBox="0 0 640 205" role="img" aria-label="New candidate records by month over the last six months">
              {[38, 94, 150].map((y) => (
                <line key={y} x1="40" y1={y} x2="600" y2={y} className="analytics-grid-line" />
              ))}
              <polyline
                points={monthlyLinePoints.map((point) => `${point.x},${point.y}`).join(' ')}
                className="analytics-line"
              />
              {monthlyLinePoints.map((point) => (
                <circle
                  key={point.key}
                  cx={point.x}
                  cy={point.y}
                  r="5"
                  className="analytics-line-point analytics-line-point-clickable"
                  role="button"
                  tabIndex="0"
                  aria-label={`Show ${point.count} candidates added in ${point.label}`}
                  onClick={() => handleMonthChartClick(point.key)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      handleMonthChartClick(point.key);
                    }
                  }}
                >
                  <title>{`${point.label}: ${point.count} candidates`}</title>
                </circle>
              ))}
              {monthlyLinePoints.map((point) => (
                <text key={`label-${point.key}`} x={point.x} y="184" textAnchor="middle" className="analytics-axis-label">
                  {point.label}
                </text>
              ))}
            </svg>
          </article>

          <article className="analytics-card analytics-status-bars-card">
            <p className="analytics-card-title">Candidates by Status</p>
            <div className="analytics-status-bars">
              {candidateStatusCounts.map((group) => (
                <button
                  type="button"
                  className="analytics-status-bar-column analytics-chart-button"
                  key={group.color}
                  onClick={() => handleStatusChartClick(group.color)}
                  aria-label={group.color === 'completed'
                    ? `Show ${group.count} ${group.label.toLowerCase()}`
                    : `Show ${group.count} ${group.label.toLowerCase()} in candidate list`}
                >
                  <strong>{group.count}</strong>
                  <div className="analytics-status-bar-track">
                    <span
                      className="analytics-status-bar"
                      style={{
                        backgroundColor: group.hex,
                        height: `${(group.count / maxStatusCount) * 100}%`
                      }}
                    />
                  </div>
                  <span>{group.label}</span>
                </button>
              ))}
            </div>
          </article>

          <article className="analytics-card analytics-status-bars-card analytics-experience-card">
            <p className="analytics-card-title">Years of Experience</p>
            <span className="analytics-card-note">Candidate experience distribution</span>
            <div className="analytics-status-bars">
              {candidateExperienceCounts.map((range) => (
                <button
                  type="button"
                  className="analytics-status-bar-column analytics-chart-button"
                  key={range.key}
                  onClick={() => handleExperienceChartClick(range.key)}
                  aria-label={`Show ${range.count} candidates with ${range.label.toLowerCase()}`}
                >
                  <strong>{range.count}</strong>
                  <div className="analytics-status-bar-track">
                    <span
                      className="analytics-status-bar"
                      style={{
                        backgroundColor: range.color,
                        height: `${(range.count / maxExperienceCount) * 100}%`
                      }}
                    />
                  </div>
                  <span>{range.label}</span>
                </button>
              ))}
            </div>
          </article>
        </div>
      </section>
      )}

      {(activeTab === 'add-candidate' || activeTab === 'voice-assistant') && (
      <main className="grid-layout" id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
        {activeTab === 'add-candidate' && (
        <section className="card">
          <h2>{editingCandidateId ? 'Edit Candidate' : 'Add Candidate'}</h2>
          <form onSubmit={handleSubmit} className="candidate-form">
            <label className="resume-upload">
              <span className="resume-upload-icon">+</span>
              <span>
                <strong>{isParsingResume ? 'Reading resume...' : 'Upload resume'}</strong>
                <small>PDF, DOCX or TXT · up to 5 MB</small>
              </span>
              <input type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" onChange={handleResumeUpload} disabled={isParsingResume} />
            </label>
            {form.resumeFileName && (
              <div className="resume-file-row">
                <p className="resume-file">Parsed from {form.resumeFileName}</p>
                <button type="button" className="remove-resume" onClick={removeResumeDetails}>Remove resume</button>
              </div>
            )}
            <input
              type="text"
              name="firstName"
              value={form.firstName}
              onChange={handleChange}
              placeholder="First Name"
            />
            <input
              type="text"
              name="lastName"
              value={form.lastName}
              onChange={handleChange}
              placeholder="Last Name"
            />
            <input
              type="text"
              name="phone"
              value={form.phone}
              onChange={handleChange}
              placeholder="Phone"
            />
            <input
              type="email"
              name="email"
              value={form.email}
              onChange={handleChange}
              placeholder="Email"
            />
            <input type="text" name="designation" value={form.designation} onChange={handleChange} placeholder="Designation" />
            <div className="candidate-fields-row">
              <input type="number" name="yearsOfExperience" value={form.yearsOfExperience} onChange={handleChange} placeholder="Years of experience" min="0" step="0.5" />
              <input type="text" name="higherQualification" value={form.higherQualification} onChange={handleChange} placeholder="Higher qualification" />
            </div>
            <textarea name="address" value={form.address} onChange={handleChange} placeholder="Address" rows="2" />
            {editingCandidateId && (
              <select name="status" value={form.status} onChange={handleChange}>
                <option value="New">New</option>
                <option value="Contacted">Contacted</option>
                <option value="Selected">Selected</option>
                <option value="Rejected">Rejected</option>
              </select>
            )}
            <div className="form-actions">
              <button type="submit" disabled={isSavingCandidate}>
                {isSavingCandidate ? 'Saving...' : editingCandidateId ? 'Update Candidate' : 'Save Candidate'}
              </button>
              {editingCandidateId && (
                <button type="button" className="secondary-button" onClick={cancelEditing}>Cancel</button>
              )}
            </div>
            {status.message && (
              <p className={`status-message ${status.type}`}>
                {status.message}
              </p>
            )}
          </form>
        </section>
        )}

        {activeTab === 'voice-assistant' && (
        <section className="card">
          <h2>Voice Assistant</h2>
          <p className="voice-context">
            {voiceCandidate ? `${voiceCandidate.FirstName} ${voiceCandidate.LastName} · ${voiceCandidate.Phone}` : 'Double-click a candidate to begin a voice interview.'}
          </p>
          <button className="voice-button" onClick={() => voiceCandidate && startVoiceInterview(voiceCandidate)} disabled={!voiceCandidate || isInterviewActive}>
            {isListening ? 'Listening...' : isInterviewActive ? 'Interview in progress...' : 'Start Voice Interview'}
          </button>
          {voiceCandidate && (
            <button className="phone-call-button" onClick={callCandidatePhone} disabled={isInterviewActive}>
              Call assistant · {voiceCandidate.Phone}
            </button>
          )}
          {isInterviewActive && <button className="secondary-button stop-voice-button" onClick={stopVoiceInterview}>Stop interview</button>}

          <div className="voice-panel">
            <p className="label">Interview flow</p>
            {isListening && (
              <div className="live-listening" role="status" aria-live="polite">
                <span className="listening-bars"><i /><i /><i /><i /><i /></span>
                <span>Listening clearly for the candidate...</span>
              </div>
            )}
            {voiceMessages.length ? voiceMessages.map((message, index) => (
              <p className={`voice-message ${message.speaker === 'HR Assistant' ? 'assistant' : 'candidate'}`} key={`${message.speaker}-${index}`}>
                <strong>{message.speaker}</strong>{message.text}
              </p>
            )) : <p>Select a candidate from the list to start the scripted interview.</p>}
            {!voiceCandidate && (
              <button type="button" className="table-action" onClick={() => switchTab('candidates')}>
                Choose from candidate list
              </button>
            )}
          </div>

          <div className="transcript-box">
            <p className="label">Transcript</p>
            <p>{voiceText || 'No response captured yet.'}</p>
          </div>
        </section>
        )}
      </main>
      )}

      {activeTab === 'interviews' && (
      <section className="interviews-layout" id="panel-interviews" role="tabpanel" aria-labelledby="tab-interviews">
        <div className="card interview-schedule-card">
          <p className="eyebrow">Interview assignment</p>
          <h2>Schedule Interview</h2>
          <p className="interviews-description">Assign an interviewer, choose the date and time, and notify both participants by email.</p>
          <form className="interview-form" onSubmit={handleScheduleInterview}>
            <label>
              Candidate
              <select name="candidateId" value={scheduleForm.candidateId} onChange={handleScheduleChange}>
                <option value="">Select candidate</option>
                {candidates.map((candidate) => (
                  <option key={candidate.Id} value={candidate.Id}>
                    {candidate.FirstName} {candidate.LastName}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Interviewer
              <select name="interviewerId" value={scheduleForm.interviewerId} onChange={handleScheduleChange}>
                <option value="">Select interviewer</option>
                {interviewers.map((interviewer) => (
                  <option key={interviewer.Id} value={interviewer.Id}>
                    {interviewer.Name} ({interviewer.Email})
                  </option>
                ))}
              </select>
            </label>
            <div className="interview-fields-row">
              <div className="interview-form-field">
                <label htmlFor="interview-date">Date</label>
                <InterviewDatePicker
                  value={scheduleForm.date}
                  minDate={formatDateForInput(new Date())}
                  onChange={(date) => setScheduleForm((current) => ({ ...current, date }))}
                />
                <div className="quick-date-options" aria-label="Quick interview dates">
                  {getQuickInterviewDates().map((option) => (
                    <button
                      type="button"
                      key={option.label}
                      className={scheduleForm.date === option.date ? 'selected' : ''}
                      onClick={() => setScheduleForm((current) => ({ ...current, date: option.date }))}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="interview-form-field">
                <label htmlFor="interview-time">Time</label>
                <InterviewTimePicker
                  value={scheduleForm.time}
                  onChange={(time) => setScheduleForm((current) => ({ ...current, time }))}
                />
              </div>
            </div>
            <div className="interview-fields-row">
              <label>
                Duration
                <select name="durationMinutes" value={scheduleForm.durationMinutes} onChange={handleScheduleChange}>
                  <option value={30}>30 minutes</option>
                  <option value={45}>45 minutes</option>
                  <option value={60}>60 minutes</option>
                  <option value={90}>90 minutes</option>
                </select>
              </label>
              <label>
                Meeting link
                <input type="url" name="meetingLink" value={scheduleForm.meetingLink} onChange={handleScheduleChange} placeholder="https://meet.example.com/..." />
              </label>
            </div>
            <button type="submit" disabled={isSchedulingInterview}>
              {isSchedulingInterview ? 'Scheduling...' : 'Schedule & Send Email'}
            </button>
            {status.message && <p className={`status-message ${status.type}`}>{status.message}</p>}
          </form>
        </div>

        <div className="card table-card">
          <div className="table-heading">
            <div>
              <p className="eyebrow">Assignments</p>
              <h2>Scheduled Interviews</h2>
            </div>
          </div>
          {scheduledInterviewSaveStatus.message && (
            <p className={`status-message ${scheduledInterviewSaveStatus.type}`} role="status">
              {scheduledInterviewSaveStatus.message}
            </p>
          )}
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>Interviewer</th>
                  <th>Date & time</th>
                  <th>Duration</th>
                  <th>Status</th>
                  <th>Meeting</th>
                  {canEditPastInterviews && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {isLoadingInterviews && (
                  <tr><td colSpan={canEditPastInterviews ? '7' : '6'} className="empty-state">Loading scheduled interviews...</td></tr>
                )}
                {!isLoadingInterviews && scheduledInterviewList.map((interview) => (
                  <tr key={interview.Id}>
                    <td>{interview.FirstName} {interview.LastName}<small className="table-subtext">{interview.CandidateEmail || 'No email'}</small></td>
                    <td>{interview.InterviewerName}<small className="table-subtext">{interview.InterviewerEmail}</small></td>
                    <td>
                      {editingScheduledInterviewId === interview.Id ? (
                        <div className="scheduled-interview-edit-fields">
                          <InterviewDatePicker
                            id={`scheduled-date-${interview.Id}`}
                            value={scheduledInterviewEdits[interview.Id]?.date || ''}
                            minDate={formatDateForInput(new Date())}
                            onChange={(date) => handleScheduledInterviewEditChange(interview.Id, 'date', date)}
                          />
                          <InterviewTimePicker
                            id={`scheduled-time-${interview.Id}`}
                            value={scheduledInterviewEdits[interview.Id]?.time || ''}
                            onChange={(time) => handleScheduledInterviewEditChange(interview.Id, 'time', time)}
                          />
                        </div>
                      ) : new Date(interview.SlotDate).toLocaleString()}
                    </td>
                    <td>{interview.DurationMinutes} min</td>
                    <td><span className="interview-status">{interview.Status}</span></td>
                    <td>{interview.MeetingLink ? <a className="resume-open-button" href={interview.MeetingLink} target="_blank" rel="noopener noreferrer">Join meeting</a> : 'Not provided'}</td>
                    {canEditPastInterviews && (
                      <td>
                        <div className="past-interview-actions">
                          {editingScheduledInterviewId === interview.Id ? (
                            <>
                              <button
                                type="button"
                                className="past-interview-save"
                                disabled={savingScheduledInterviewId === interview.Id}
                                onClick={() => handleSaveScheduledInterview(interview.Id)}
                              >
                                {savingScheduledInterviewId === interview.Id ? 'Saving...' : 'Save'}
                              </button>
                              <button
                                type="button"
                                className="past-interview-cancel"
                                disabled={savingScheduledInterviewId === interview.Id}
                                onClick={() => cancelEditingScheduledInterview(interview)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="past-interview-edit"
                              onClick={() => startEditingScheduledInterview(interview)}
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {!isLoadingInterviews && !scheduledInterviewList.length && (
                  <tr><td colSpan={canEditPastInterviews ? '7' : '6'} className="empty-state">No upcoming or today interviews are scheduled.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

      </section>
      )}

      {activeTab === 'past-interviews' && (
      <section className="card table-card past-interviews-card" id="panel-past-interviews" role="tabpanel" aria-labelledby="tab-past-interviews">
        <div className="table-heading">
          <div>
            <p className="eyebrow">Interview history</p>
            <h2>Past Interviews</h2>
          </div>
        </div>
        {pastInterviewSaveStatus.message && (
          <p className={`status-message ${pastInterviewSaveStatus.type}`} role="status">
            {pastInterviewSaveStatus.message}
          </p>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Candidate</th>
                <th>Interviewer</th>
                <th>Date & time</th>
                <th>Duration</th>
                <th>Status</th>
                <th>Remarks</th>
                {canEditPastInterviews && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {isLoadingInterviews && (
                <tr><td colSpan={canEditPastInterviews ? '7' : '6'} className="empty-state">Loading interview history...</td></tr>
              )}
              {!isLoadingInterviews && pastInterviews.map((interview) => {
                const edit = pastInterviewEdits[interview.Id] || {
                  status: interview.Status,
                  remarks: interview.Remarks || ''
                };
                const isEditing = canEditPastInterviews && editingPastInterviewId === interview.Id;
                return (
                  <tr key={interview.Id}>
                    <td>{interview.FirstName} {interview.LastName}<small className="table-subtext">{interview.CandidateEmail || 'No email'}</small></td>
                    <td>{interview.InterviewerName}<small className="table-subtext">{interview.InterviewerEmail}</small></td>
                    <td>{new Date(interview.SlotDate).toLocaleString()}</td>
                    <td>{interview.DurationMinutes} min</td>
                    <td>
                      {isEditing ? (
                        <select
                          className="past-interview-edit-input"
                          aria-label={`Status for ${interview.FirstName} ${interview.LastName}`}
                          value={edit.status}
                          onChange={(event) => handlePastInterviewEditChange(interview.Id, 'status', event.target.value)}
                        >
                          {!pastInterviewStatusOptions.includes(edit.status) && (
                            <option value={edit.status}>{edit.status}</option>
                          )}
                          {pastInterviewStatusOptions.map((option) => (
                            <option key={option} value={option}>{option}</option>
                          ))}
                        </select>
                      ) : <span className="interview-status">{interview.Status}</span>}
                    </td>
                    <td>
                      {isEditing ? (
                        <textarea
                          className="past-interview-edit-input"
                          aria-label={`Remarks for ${interview.FirstName} ${interview.LastName}`}
                          value={edit.remarks}
                          maxLength="500"
                          rows="2"
                          onChange={(event) => handlePastInterviewEditChange(interview.Id, 'remarks', event.target.value)}
                        />
                      ) : (interview.Remarks || 'No remarks recorded.')}
                    </td>
                    {canEditPastInterviews && (
                      <td>
                        <div className="past-interview-actions">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                className="past-interview-save"
                                disabled={savingPastInterviewId === interview.Id}
                                onClick={() => handleSavePastInterview(interview.Id)}
                              >
                                {savingPastInterviewId === interview.Id ? 'Saving...' : 'Save'}
                              </button>
                              <button
                                type="button"
                                className="past-interview-cancel"
                                disabled={savingPastInterviewId === interview.Id}
                                onClick={() => cancelEditingPastInterview(interview)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="past-interview-edit"
                              onClick={() => startEditingPastInterview(interview)}
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
              {!isLoadingInterviews && !pastInterviews.length && (
                <tr><td colSpan={canEditPastInterviews ? '7' : '6'} className="empty-state">No past interviews yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {activeTab === 'candidates' && (
      <section className="card table-card" id="panel-candidates" role="tabpanel" aria-labelledby="tab-candidates">
        <div className="table-heading">
          <div>
            <h2>Candidate List</h2>
            {(activeStatusGroup || selectedMonth || activeExperienceGroup) && (
              <div className="candidate-filter-summary">
                <span>
                  Showing {activeStatusGroup || activeExperienceGroup || `candidates added in ${monthlyCandidateCounts.find((month) => month.key === selectedMonth)?.label}`}
                </span>
                <button
                  type="button"
                  className="clear-filter-button"
                  onClick={() => {
                    setSelectedStatus(null);
                    setSelectedMonth(null);
                    setSelectedExperience(null);
                  }}
                >
                  Clear filter
                </button>
              </div>
            )}
          </div>
          <input
            type="search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Search candidates"
            aria-label="Search candidates"
          />
        </div>
        <div className="table-scroll">
          <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Phone</th>
              <th>Email</th>
              <th>Designation</th>
              <th>Experience</th>
              <th>Address</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoadingCandidates && (
              <tr className="loading-row">
                <td colSpan="8"><span className="table-loader" />Loading candidates from HR records...</td>
              </tr>
            )}
            {!isLoadingCandidates && filteredCandidates.map((candidate) => (
              <tr key={candidate.Id} onClick={() => setVoiceCandidate(candidate)} onDoubleClick={() => startVoiceInterview(candidate)} title="Click to select, double-click to start voice interview" className={voiceCandidate?.Id === candidate.Id ? 'selected-candidate' : ''}>
                <td>{candidate.FirstName} {candidate.LastName}</td>
                <td>{candidate.Phone}</td>
                <td>{candidate.Email || 'N/A'}</td>
                <td>{candidate.Designation || 'N/A'}</td>
                <td>{candidate.YearsOfExperience ? `${candidate.YearsOfExperience} yrs` : 'N/A'}</td>
                <td>{candidate.Address || 'N/A'}</td>
                <td>{candidate.Status}</td>
                <td className="action-buttons">
                  <button type="button" className="table-action" onClick={() => startEditing(candidate)}>Edit</button>
                  <button type="button" className="table-action danger" onClick={() => deleteCandidate(candidate)} disabled={deletingCandidateId === candidate.Id}>
                    {deletingCandidateId === candidate.Id ? 'Deleting...' : 'Delete'}
                  </button>
                </td>
              </tr>
            ))}
            {!isLoadingCandidates && !filteredCandidates.length && (
              <tr>
                <td colSpan="8" className="empty-state">No candidates found.</td>
              </tr>
            )}
          </tbody>
          </table>
        </div>
      </section>
      )}

      {activeTab === 'resumes' && (
      <section className="card table-card resumes-card" id="panel-resumes" role="tabpanel" aria-labelledby="tab-resumes">
        <div className="table-heading">
          <div>
            <p className="eyebrow">Candidate documents</p>
            <h2>Resumes</h2>
            <p className="resumes-description">Open the original resume file uploaded for each candidate.</p>
          </div>
          <input
            type="search"
            value={resumeSearchTerm}
            onChange={(event) => setResumeSearchTerm(event.target.value)}
            placeholder="Search candidates or resumes"
            aria-label="Search candidates or resumes"
          />
        </div>
        <div className="table-scroll">
          <table className="resume-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Location</th>
                <th>Resume</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {isLoadingCandidates && (
                <tr className="loading-row">
                  <td colSpan="4"><span className="table-loader" />Loading resumes from HR records...</td>
                </tr>
              )}
              {!isLoadingCandidates && filteredResumeCandidates.map((candidate) => (
                <tr key={candidate.Id}>
                  <td className="resume-candidate-name">{candidate.FirstName} {candidate.LastName}</td>
                  <td>{candidate.Address || 'Not provided'}</td>
                  <td>{candidate.ResumeFileName || 'No resume uploaded'}</td>
                  <td>
                    {candidate.ResumeFileName
                      ? (
                        <a
                          className="resume-open-button"
                          href={`${API_URL}/candidates/${candidate.Id}/resume`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Open original resume
                        </a>
                      )
                      : '—'}
                  </td>
                </tr>
              ))}
              {!isLoadingCandidates && !filteredResumeCandidates.length && (
                <tr>
                  <td colSpan="4" className="empty-state">No candidates match your search.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      )}
      </div>
      </div>
      {(isDailyReminderOpen || upcomingInterviewAlert) && (
        <div className="daily-reminder-overlay">
          <section
            className="daily-reminder"
            role="dialog"
            aria-modal="true"
            aria-labelledby="daily-reminder-title"
            aria-describedby="daily-reminder-description"
          >
            <header className="daily-reminder-header">
              <button
                type="button"
                className="daily-reminder-close"
                aria-label={upcomingInterviewAlert ? 'Close upcoming interview reminder' : "Close today's interview reminder"}
                onClick={() => {
                  if (upcomingInterviewAlert) setUpcomingInterviewAlert(null);
                  else setIsDailyReminderOpen(false);
                }}
              >
                ×
              </button>
              <div>
                <p className="daily-reminder-date">
                  {new Date().toLocaleDateString(undefined, {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric'
                  })}
                </p>
                <h2 id="daily-reminder-title">
                  {upcomingInterviewAlert
                    ? `Interview starting soon, ${user.name.split(' ')[0]}`
                    : `${getTimeBasedGreeting()}, ${user.name.split(' ')[0]} 👋`}
                </h2>
                <p id="daily-reminder-description">
                  {upcomingInterviewAlert
                    ? `${upcomingInterviewAlert.FirstName} ${upcomingInterviewAlert.LastName}'s interview starts in about ${upcomingInterviewAlert.reminderMinutes} minute${upcomingInterviewAlert.reminderMinutes === 1 ? '' : 's'}.`
                    : todayInterviews.length
                      ? `You have ${todayInterviews.length} interview${todayInterviews.length === 1 ? '' : 's'} scheduled for today.`
                      : 'There are no interviews scheduled for today.'}
                </p>
              </div>
              <div className="daily-reminder-illustration" aria-hidden="true">✓</div>
            </header>

            <div className="daily-reminder-content">
              <div className="daily-reminder-list-heading">
                <h3>{upcomingInterviewAlert ? 'Upcoming interview' : "Today's interview schedule"}</h3>
                <span>
                  {upcomingInterviewAlert
                    ? new Date(upcomingInterviewAlert.SlotDate).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
                    : `${todayInterviews.length} ${todayInterviews.length === 1 ? 'interview' : 'interviews'}`}
                </span>
              </div>
              <ul className="daily-reminder-list">
                {(upcomingInterviewAlert ? [upcomingInterviewAlert] : todayInterviews).map((interview) => (
                  <li className="daily-reminder-item" key={interview.Id}>
                    <div className="daily-reminder-time">
                      {new Date(interview.SlotDate).toLocaleTimeString(undefined, {
                        hour: 'numeric',
                        minute: '2-digit'
                      })}
                    </div>
                    <div className="daily-reminder-details">
                      <strong>{interview.FirstName} {interview.LastName}</strong>
                      <span>{interview.InterviewerName} · {interview.DurationMinutes} min</span>
                    </div>
                    {interview.MeetingLink && (
                      <a
                        className="daily-reminder-meeting"
                        href={interview.MeetingLink}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Join
                      </a>
                    )}
                  </li>
                ))}
                {!upcomingInterviewAlert && !todayInterviews.length && (
                  <li className="daily-reminder-empty">No interviews are scheduled for today.</li>
                )}
              </ul>
              <div className="daily-reminder-actions">
                <button
                  type="button"
                  className="daily-reminder-dismiss"
                  onClick={() => {
                    if (upcomingInterviewAlert) setUpcomingInterviewAlert(null);
                    else setIsDailyReminderOpen(false);
                  }}
                >
                  {upcomingInterviewAlert ? 'Dismiss reminder' : 'Got it'}
                </button>
                <button
                  type="button"
                  className="daily-reminder-view"
                  onClick={() => {
                    setUpcomingInterviewAlert(null);
                    setIsDailyReminderOpen(false);
                    switchTab('interviews');
                  }}
                >
                  View interview schedule <span aria-hidden="true">→</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default App;

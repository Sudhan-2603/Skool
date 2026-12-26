import { 
  signInWithEmailAndPassword, 
  signInWithPopup, 
  signOut 
} from "firebase/auth";
import { auth, googleProvider, facebookProvider } from "../config/firebase";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

export const fetchWithTimeout = async (url, options = {}, timeoutMs = 60000) => {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return response;
  } catch (err) {
    clearTimeout(id);
    throw err;
  }
};

export const isUserAdmin = (email) =>
  email?.toLowerCase() === localStorage.getItem('preskool-email') &&
  localStorage.getItem('preskool-role') === 'admin';

async function apiCall(endpoint, method = 'GET', body, token = localStorage.getItem('preskool-token')) {
  const response = await fetchWithTimeout(API_URL + endpoint, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: body == null ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || 'Request failed (' + response.status + ')');
    error.status = response.status;
    throw error;
  }
  return data;
}

function clearSession() {
  for (const field of ['token', 'role', 'email', 'user-name', 'active-student', 'active-student-id', 'active-class', 'student-data']) {
    localStorage.removeItem('preskool-' + field);
  }
}

function remember({ user, token }) {
  if (!user || !token) throw new Error('Invalid session');
  clearSession();
  const role = user.role || 'student';
  localStorage.setItem('preskool-token', token);
  localStorage.setItem('preskool-role', role);
  localStorage.setItem('preskool-email', user.email);
  localStorage.setItem('preskool-user-name', user.name || user.email.split('@')[0]);
  return { user, token, role };
}

async function firebaseSession({ user }) {
  return remember(await apiCall('/auth/firebase', 'POST', { idToken: await user.getIdToken() }, null));
}

export async function loginUser(email, password) {
  email = email.trim().toLowerCase();
  try {
    return remember(await apiCall('/auth/login', 'POST', { email, password }, null));
  } catch (error) {
    if (error.status !== 401) throw error;
    return firebaseSession(await signInWithEmailAndPassword(auth, email, password));
  }
}

export const registerUser = async data => remember(await apiCall('/auth/register', 'POST', data, null));
export const signInWithGoogle = async () => firebaseSession(await signInWithPopup(auth, googleProvider));
export const signInWithFacebook = async () => firebaseSession(await signInWithPopup(auth, facebookProvider));
export const logoutUser = async () => {
  clearSession();
  await signOut(auth);
};
export const getMe = async (email) => apiCall(`/auth/me${email ? `?email=${encodeURIComponent(email)}` : ''}`);
export const getDashboardStats = async (period = 'This Month') => apiCall(`/stats/overview${period ? `?period=${encodeURIComponent(period)}` : ''}`);

// Helper to format query string
const buildQuery = (params) => {
  if (!params) return "";
  if (typeof params === "string") return params.startsWith("?") ? params : `?${params}`;
  if (typeof params === "object") {
    const qs = new URLSearchParams(params).toString();
    return qs ? `?${qs}` : "";
  }
  return "";
};

// --- DATA (MongoDB via Backend) ---
export const getStudents = async (params) => apiCall(`/students${buildQuery(params)}`);
export const getStudent = async (id) => apiCall(`/students/${id}`);
export const createStudent = async (data) => apiCall("/students", "POST", data);
export const updateStudent = async (id, data) => apiCall(`/students/${id}`, "PUT", data);
export const deleteStudent = async (id) => apiCall(`/students/${id}`, "DELETE");

export const getStaff = async (roleFilter) => apiCall(`/staff${roleFilter ? `?role=${roleFilter}` : ''}`);
export const getStaffMember = async (id) => apiCall(`/staff/${id}`);
export const createStaff = async (data) => apiCall("/staff", "POST", data);
export const updateStaff = async (id, data) => apiCall(`/staff/${id}`, "PUT", data);
export const deleteStaff = async (id) => apiCall(`/staff/${id}`, "DELETE");

export const getClasses = async (params) => apiCall(`/classes${buildQuery(params)}`);
export const getClass = async (id) => apiCall(`/classes/${id}`);
export const createClass = async (data) => apiCall("/classes", "POST", data);
export const updateClass = async (id, data) => apiCall(`/classes/${id}`, "PUT", data);
export const deleteClass = async (id) => apiCall(`/classes/${id}`, "DELETE");

export const getSubjects = async () => apiCall("/subjects");
export const getSubject = async (id) => apiCall(`/subjects/${id}`);
export const createSubject = async (data) => apiCall("/subjects", "POST", data);
export const updateSubject = async (id, data) => apiCall(`/subjects/${id}`, "PUT", data);
export const deleteSubject = async (id) => apiCall(`/subjects/${id}`, "DELETE");

export const getTimetables = async () => apiCall("/timetables");
export const getTimetable = async (id) => apiCall(`/timetables/${id}`);
export const createTimetable = async (data) => apiCall("/timetables", "POST", data);
export const updateTimetable = async (id, data) => apiCall(`/timetables/${id}`, "PUT", data);
export const deleteTimetable = async (id) => apiCall(`/timetables/${id}`, "DELETE");

export const getNotices = async () => apiCall("/notices");
export const getNotice = async (id) => apiCall(`/notices/${id}`);
export const createNotice = async (data) => apiCall("/notices", "POST", data);
export const updateNotice = async (id, data) => apiCall(`/notices/${id}`, "PUT", data);
export const deleteNotice = async (id) => apiCall(`/notices/${id}`, "DELETE");

export const getLibraryBooks = async () => apiCall("/libraryBooks");
export const createLibraryBook = async (data) => apiCall("/libraryBooks", "POST", data);
export const updateLibraryBook = async (id, data) => apiCall(`/libraryBooks/${id}`, "PUT", data);
export const deleteLibraryBook = async (id) => apiCall(`/libraryBooks/${id}`, "DELETE");

export const getTransports = async () => apiCall("/transport");
export const createTransport = async (data) => apiCall("/transport", "POST", data);
export const updateTransport = async (id, data) => apiCall(`/transport/${id}`, "PUT", data);
export const deleteTransport = async (id) => apiCall(`/transport/${id}`, "DELETE");

export const getTransportRoutes = async () => apiCall("/transport-routes");
export const createTransportRoute = async (data) => apiCall("/transport-routes", "POST", data);
export const updateTransportRoute = async (id, data) => apiCall(`/transport-routes/${id}`, "PUT", data);
export const deleteTransportRoute = async (id) => apiCall(`/transport-routes/${id}`, "DELETE");

export const getHostels = async () => apiCall("/hostels");
export const createHostel = async (data) => apiCall("/hostels", "POST", data);
export const updateHostel = async (id, data) => apiCall(`/hostels/${id}`, "PUT", data);
export const deleteHostel = async (id) => apiCall(`/hostels/${id}`, "DELETE");

export const getFees = async () => apiCall("/fees");
export const getFee = async (id) => apiCall(`/fees/${id}`);
export const createFee = async (data) => apiCall("/fees", "POST", data);
export const updateFee = async (id, data) => apiCall(`/fees/${id}`, "PUT", data);
export const deleteFee = async (id) => apiCall(`/fees/${id}`, "DELETE");

export const getPayrolls = async () => apiCall("/payrolls");
export const getPayroll = async (id) => apiCall(`/payrolls/${id}`);
export const createPayroll = async (data) => apiCall("/payrolls", "POST", data);
export const updatePayroll = async (id, data) => apiCall(`/payrolls/${id}`, "PUT", data);
export const deletePayroll = async (id) => apiCall(`/payrolls/${id}`, "DELETE");

export const getOnlineClasses = async () => apiCall("/onlineClasses");
export const getOnlineClass = async (id) => apiCall(`/onlineClasses/${id}`);
export const createOnlineClass = async (data) => apiCall("/onlineClasses", "POST", data);
export const updateOnlineClass = async (id, data) => apiCall(`/onlineClasses/${id}`, "PUT", data);
export const deleteOnlineClass = async (id) => apiCall(`/onlineClasses/${id}`, "DELETE");

export const getAssignments = async () => apiCall("/assignments");
export const getAssignment = async (id) => apiCall(`/assignments/${id}`);
export const createAssignment = async (data) => apiCall("/assignments", "POST", data);
export const updateAssignment = async (id, data) => apiCall(`/assignments/${id}`, "PUT", data);
export const deleteAssignment = async (id) => apiCall(`/assignments/${id}`, "DELETE");

export const getResults = async (params) => apiCall(`/results${buildQuery(params)}`);
export const getResult = async (id) => apiCall(`/results/${id}`);
export const createResult = async (data) => apiCall("/results", "POST", data);
export const updateResult = async (id, data) => apiCall(`/results/${id}`, "PUT", data);
export const deleteResult = async (id) => apiCall(`/results/${id}`, "DELETE");

export const getAttendance = async (params) => apiCall(`/attendance${buildQuery(params)}`);
export const getAttendanceRecord = async (id) => apiCall(`/attendance/${id}`);
export const createAttendance = async (data) => apiCall("/attendance", "POST", data);
export const updateAttendance = async (id, data) => apiCall(`/attendance/${id}`, "PUT", data);
export const deleteAttendance = async (id) => apiCall(`/attendance/${id}`, "DELETE");

export const getLeaveRequests = async () => apiCall("/leaveRequests");
export const getLeaveRequest = async (id) => apiCall(`/leaveRequests/${id}`);
export const createLeaveRequest = async (data) => apiCall("/leaveRequests", "POST", data);
export const updateLeaveRequest = async (id, data) => apiCall(`/leaveRequests/${id}`, "PUT", data);
export const deleteLeaveRequest = async (id) => apiCall(`/leaveRequests/${id}`, "DELETE");

export const getFeedbacks = async () => apiCall("/feedbacks");
export const getFeedback = async (id) => apiCall(`/feedbacks/${id}`);
export const createFeedback = async (data) => apiCall("/feedbacks", "POST", data);
export const deleteFeedback = async (id) => apiCall(`/feedbacks/${id}`, "DELETE");

// Unused mocks
export const getInventory = async () => apiCall("/inventory");
export const createInventory = async (data) => apiCall("/inventory", "POST", data);
export const updateInventory = async (id, data) => apiCall(`/inventory/${id}`, "PUT", data);
export const deleteInventory = async (id) => apiCall(`/inventory/${id}`, "DELETE");

export const getAccounts = async () => ({ accounts: [] });
export const getAccount = async () => null;
export const createAccount = async () => null;
export const updateAccount = async () => null;
export const deleteAccount = async () => null;

export const deleteEvent = async () => null;
export const createEvent = async () => null;
export const updateEvent = async () => null;
export const deleteUser = async () => null;
export const createUser = async () => null;
export const updateUser = async () => null;

export const createNotification = async (data) => ({ notification: data });
export const getNotifications = async () => ({ notifications: [] });
export const deleteNotification = async () => null;


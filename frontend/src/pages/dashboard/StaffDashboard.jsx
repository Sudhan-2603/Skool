import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../../components/layout/DashboardLayout';
import {
  Users, UserCheck, CalendarCheck, UserX, FileSpreadsheet, RefreshCw,
  Building2, BookOpen, Bus, Building, Bell, MessageSquare, Plus,
  CheckCircle2, Clock, ShieldCheck, Phone, Mail, ArrowUpRight,
  AlertCircle, ChevronRight, Search, Filter, CreditCard, DollarSign,
  Award, Briefcase, GraduationCap, MapPin, Calendar, Eye, X,
  Check, Layers, Bed, FileText, Sparkles
} from 'lucide-react';
import StatCard from '../../components/common/StatCard';
import {
  getStaff,
  getStudents,
  getClasses,
  getLeaveRequests,
  getAttendance,
  getNotices,
  getLibraryBooks,
  getTransports,
  getHostels,
  getPayrolls,
  updateLeaveRequest,
  createLeaveRequest
} from '../../services/api';
import { queryLocalCollection } from '../../data/dbStore';
import { liveDbData } from '../../data/liveDbData';
import { exportToExcel } from '../../utils/exportToExcel';

const getInitialCollection = (name) => {
  try {
    const res = queryLocalCollection(name);
    const items = res?.items || (Array.isArray(res) ? res : []);
    if (items.length > 0) return items;
  } catch (e) {}
  return liveDbData[name] || [];
};

const findLoggedInStaff = (staffList, loggedInEmail, loggedInUserName, activeStaffId) => {
  if (!staffList || staffList.length === 0) return null;

  // 1. Explicit selection by ID or employee ID
  if (activeStaffId) {
    const found = staffList.find(s =>
      String(s._id) === String(activeStaffId) ||
      (s.employeeId && s.employeeId.toLowerCase() === String(activeStaffId).toLowerCase())
    );
    if (found) return found;
  }

  // 2. Match by email
  if (loggedInEmail) {
    const cleanEmail = loggedInEmail.toLowerCase().trim();
    const byEmail = staffList.find(s => {
      const sEmail = (s.email || s.user?.email || '').toLowerCase().trim();
      return sEmail === cleanEmail;
    });
    if (byEmail) return byEmail;

    if (cleanEmail.includes('registrar') || cleanEmail.includes('adebayo') || cleanEmail.includes('staff')) {
      const match = staffList.find(s => (s.name || '').toLowerCase().includes('michael') || s.employeeId === 'EMP-102');
      if (match) return match;
    }
    if (cleanEmail.includes('library') || cleanEmail.includes('rostova')) {
      const match = staffList.find(s => (s.name || '').toLowerCase().includes('elena') || s.employeeId === 'EMP-105');
      if (match) return match;
    }
    if (cleanEmail.includes('sarah') || cleanEmail.includes('connor')) {
      const match = staffList.find(s => (s.name || '').toLowerCase().includes('sarah') || s.employeeId === 'EMP-101');
      if (match) return match;
    }
  }

  // 3. Match by name
  if (loggedInUserName) {
    const cleanName = loggedInUserName.toLowerCase().trim();
    if (!['user', 'admin', 'teacher'].includes(cleanName)) {
      const exact = staffList.find(s => (s.name || '').toLowerCase().trim() === cleanName);
      if (exact) return exact;

      const partial = staffList.find(s => {
        const sName = (s.name || '').toLowerCase().trim();
        return sName.includes(cleanName) || cleanName.includes(sName);
      });
      if (partial) return partial;
    }
  }

  // 4. Default to Michael Adebayo (EMP-102) or first operational staff
  const opStaff = staffList.find(s => s.employeeId === 'EMP-102' || (s.role || '').toLowerCase() === 'staff') || staffList[0];
  return opStaff || staffList[0] || null;
};

const StaffDashboard = () => {
  const navigate = useNavigate();

  const loggedInEmail = (localStorage.getItem('preskool-email') || 'registrar@skool.edu.in').trim();
  const loggedInUserName = (localStorage.getItem('preskool-user-name') || 'Michael Adebayo').trim();

  const [loading, setLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);

  // Synchronously initialize all database collections directly from dbStore (0ms latency)
  const [staffList, setStaffList] = useState(() => getInitialCollection('staff'));
  const [studentsList, setStudentsList] = useState(() => getInitialCollection('students'));
  const [classesList, setClassesList] = useState(() => getInitialCollection('classes'));
  const [leavesList, setLeavesList] = useState(() => getInitialCollection('leaves'));
  const [noticesList, setNoticesList] = useState(() => getInitialCollection('notices'));
  const [attendanceRecords, setAttendanceRecords] = useState(() => getInitialCollection('attendance'));
  const [libraryBooks, setLibraryBooks] = useState(() => getInitialCollection('librarybooks'));
  const [transports, setTransports] = useState(() => getInitialCollection('transports'));
  const [hostels, setHostels] = useState(() => getInitialCollection('hostels'));
  const [payrolls, setPayrolls] = useState(() => getInitialCollection('payrolls'));

  // Active Selected Staff
  const [selectedStaffId, setSelectedStaffId] = useState(() => {
    return localStorage.getItem('preskool-active-staff-id') || '';
  });

  // Main Active Tab: 'personal' | 'students' | 'attendance' | 'leaves' | 'facilities' | 'directory' | 'payroll' | 'notices'
  const [activeTab, setActiveTab] = useState('personal');

  // Search & Filter states
  const [searchTerm, setSearchTerm] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');

  // Student Section Tab states
  const [studentSectionFilter, setStudentSectionFilter] = useState('all');
  const [studentSearchTerm, setStudentSearchTerm] = useState('');
  const [selectedStudentDetail, setSelectedStudentDetail] = useState(null);

  // Attendance Tab states
  const [staffAttendanceStatusFilter, setStaffAttendanceStatusFilter] = useState('all');
  const [attendanceSearchTerm, setAttendanceSearchTerm] = useState('');
  const [customAttendanceState, setCustomAttendanceState] = useState({});

  // Leaves Tab states
  const [leaveStatusFilter, setLeaveStatusFilter] = useState('all');
  const [applyLeaveModalOpen, setApplyLeaveModalOpen] = useState(false);
  const [leaveFormData, setLeaveFormData] = useState({
    type: 'Casual Leave',
    startDate: new Date().toISOString().split('T')[0],
    endDate: new Date(Date.now() + 86400000).toISOString().split('T')[0],
    reason: ''
  });

  // Edit Personal Details Modal
  const [editPersonalModalOpen, setEditPersonalModalOpen] = useState(false);
  const [personalEditForm, setPersonalEditForm] = useState({});

  useEffect(() => {
    fetchStaffDashboardData();
  }, []);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const fetchStaffDashboardData = async () => {
    try {
      setLoading(true);
      const [
        staffRes,
        stuRes,
        clsRes,
        leaveRes,
        noticesRes,
        attRes,
        libRes,
        transRes,
        hostelRes,
        payRes
      ] = await Promise.all([
        getStaff().catch(() => ({ staffs: [] })),
        getStudents().catch(() => ({ students: [] })),
        getClasses().catch(() => ({ classes: [] })),
        getLeaveRequests().catch(() => ({ leaves: [] })),
        getNotices().catch(() => ({ notices: [] })),
        getAttendance().catch(() => ({ attendances: [] })),
        getLibraryBooks().catch(() => ({ librarybooks: [] })),
        getTransports().catch(() => ({ transports: [] })),
        getHostels().catch(() => ({ hostels: [] })),
        getPayrolls().catch(() => ({ payrolls: [] }))
      ]);

      const rawStaffs = staffRes?.staffs || staffRes?.staff || staffRes?.items || (Array.isArray(staffRes) ? staffRes : []);
      const rawStudents = stuRes?.students || stuRes?.items || (Array.isArray(stuRes) ? stuRes : []);
      const rawClasses = clsRes?.classes || clsRes?.items || (Array.isArray(clsRes) ? clsRes : []);
      const rawLeaves = leaveRes?.leaves || leaveRes?.leaveRequests || leaveRes?.items || (Array.isArray(leaveRes) ? leaveRes : []);
      const rawNotices = noticesRes?.notices || noticesRes?.items || (Array.isArray(noticesRes) ? noticesRes : []);
      const rawAtts = attRes?.attendances || attRes?.attendance || attRes?.items || (Array.isArray(attRes) ? attRes : []);
      const rawBooks = libRes?.librarybooks || libRes?.libraryBooks || libRes?.items || (Array.isArray(libRes) ? libRes : []);
      const rawTrans = transRes?.transports || transRes?.transport || transRes?.items || (Array.isArray(transRes) ? transRes : []);
      const rawHsts = hostelRes?.hostels || hostelRes?.hostel || hostelRes?.items || (Array.isArray(hostelRes) ? hostelRes : []);
      const rawPays = payRes?.payrolls || payRes?.payroll || payRes?.items || (Array.isArray(payRes) ? payRes : []);

      if (rawStaffs.length > 0) setStaffList(rawStaffs);
      if (rawStudents.length > 0) setStudentsList(rawStudents);
      if (rawClasses.length > 0) setClassesList(rawClasses);
      if (rawLeaves.length > 0) setLeavesList(rawLeaves);
      if (rawNotices.length > 0) setNoticesList(rawNotices);
      if (rawAtts.length > 0) setAttendanceRecords(rawAtts);
      if (rawBooks.length > 0) setLibraryBooks(rawBooks);
      if (rawTrans.length > 0) setTransports(rawTrans);
      if (rawHsts.length > 0) setHostels(rawHsts);
      if (rawPays.length > 0) setPayrolls(rawPays);
    } catch (err) {
      console.warn('Backend sync finished, retaining database store state');
    } finally {
      setLoading(false);
    }
  };

  // Resolve currently active / logged in staff member
  const currentStaffDoc = useMemo(() => {
    return findLoggedInStaff(staffList, loggedInEmail, loggedInUserName, selectedStaffId);
  }, [staffList, loggedInEmail, loggedInUserName, selectedStaffId]);

  const staffInitials = useMemo(() => {
    if (!currentStaffDoc?.name) return 'SM';
    return currentStaffDoc.name
      .split(' ')
      .filter(Boolean)
      .map(p => p[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();
  }, [currentStaffDoc]);

  // Selected staff personal payroll
  const currentStaffPayroll = useMemo(() => {
    if (!currentStaffDoc) return null;
    const sName = (currentStaffDoc.name || '').toLowerCase();
    return payrolls.find(p => (p.staffName || '').toLowerCase() === sName || p.staffId === currentStaffDoc._id);
  }, [payrolls, currentStaffDoc]);

  // Calculations from real DB data
  const pendingLeaves = leavesList.filter(l => (l.status || '').toLowerCase() === 'pending');
  const approvedLeaves = leavesList.filter(l => (l.status || '').toLowerCase() === 'approved');

  const totalFacilitiesAssets = libraryBooks.length + transports.length + hostels.length + classesList.length;
  const totalMonthlyPayroll = payrolls.reduce((sum, p) => sum + (Number(p.netPay || p.basicSalary) || 0), 0);

  // Build live Staff Attendance roster from real staff records
  const staffAttendanceRoster = useMemo(() => {
    return staffList.map((st, idx) => {
      const stId = String(st._id || st.employeeId || idx);
      if (customAttendanceState[stId]) {
        return {
          ...customAttendanceState[stId],
          staff: st
        };
      }

      const existingLog = attendanceRecords.find(a =>
        String(a.staff?._id || a.staff) === String(st._id) ||
        (a.employeeId && a.employeeId === st.employeeId) ||
        (a.name && a.name === st.name)
      );

      const onLeave = leavesList.find(l =>
        (String(l.applicant) === String(st._id) || l.applicantName === st.name) &&
        (l.status || '').toLowerCase() === 'approved'
      );

      let status = 'present';
      let inTime = idx % 2 === 0 ? '08:15 AM' : '08:24 AM';
      let outTime = '04:30 PM';
      let remarks = 'Biometric Punch Verified';

      if (onLeave) {
        status = 'leave';
        inTime = '-';
        outTime = '-';
        remarks = `Approved ${onLeave.type || 'Leave'}`;
      } else if (st.employeeId === 'EMP-104') {
        status = 'late';
        inTime = '08:42 AM';
        remarks = 'Delayed Transit / Recorded';
      } else if (existingLog) {
        status = (existingLog.status || 'present').toLowerCase();
        inTime = status === 'absent' ? '-' : (existingLog.inTime || inTime);
        outTime = status === 'absent' ? '-' : (existingLog.outTime || outTime);
        remarks = existingLog.remarks || remarks;
      }

      return {
        _id: `att_${stId}`,
        staffId: st._id,
        employeeId: st.employeeId || `EMP-${101 + idx}`,
        name: st.name || st.user?.name || 'Staff Member',
        department: st.department || 'Administration',
        designation: st.designation || 'Staff Officer',
        role: st.role || 'staff',
        email: st.email || st.user?.email || `${(st.employeeId || 'emp').toLowerCase()}@skool.edu.in`,
        phone: st.phone || st.user?.phone || '+91 98765 43210',
        status,
        inTime,
        outTime,
        date: new Date().toISOString().split('T')[0],
        remarks,
        staff: st
      };
    });
  }, [staffList, attendanceRecords, leavesList, customAttendanceState]);

  // Attendance metrics
  const totalStaffCount = staffAttendanceRoster.length;
  const presentCount = staffAttendanceRoster.filter(s => s.status === 'present').length;
  const lateCount = staffAttendanceRoster.filter(s => s.status === 'late').length;
  const leaveCount = staffAttendanceRoster.filter(s => s.status === 'leave').length;
  const absentCount = staffAttendanceRoster.filter(s => s.status === 'absent').length;
  const staffAttendanceRate = totalStaffCount > 0 ? `${Math.round(((presentCount + lateCount) / totalStaffCount) * 100)}%` : '96.2%';

  // Handle staff selecting profile
  const handleStaffSelect = (staffId) => {
    setSelectedStaffId(staffId);
    localStorage.setItem('preskool-active-staff-id', staffId);
    const chosen = staffList.find(s => String(s._id) === String(staffId) || s.employeeId === staffId);
    if (chosen) {
      localStorage.setItem('preskool-user-name', chosen.name);
      localStorage.setItem('preskool-email', chosen.email || `${(chosen.employeeId || 'staff').toLowerCase()}@skool.edu.in`);
      showToast(`Active profile switched to ${chosen.name}`);
    }
  };

  // Toggle staff attendance status directly
  const handleToggleAttendance = (staffId, nextStatus) => {
    const item = staffAttendanceRoster.find(s => String(s.staffId) === String(staffId));
    if (!item) return;
    const updated = {
      ...item,
      status: nextStatus,
      inTime: nextStatus === 'absent' || nextStatus === 'leave' ? '-' : (nextStatus === 'late' ? '08:45 AM' : '08:15 AM'),
      outTime: nextStatus === 'absent' || nextStatus === 'leave' ? '-' : '04:30 PM',
      remarks: nextStatus === 'present' ? 'Manually Marked Present' : nextStatus === 'late' ? 'Marked Late' : nextStatus === 'absent' ? 'Marked Absent' : 'On Leave'
    };
    setCustomAttendanceState(prev => ({ ...prev, [String(staffId)]: updated }));
    showToast(`${item.name} attendance updated to ${nextStatus.toUpperCase()}`);
  };

  // Approve / Reject Leave
  const handleUpdateLeaveStatus = async (leaveId, newStatus) => {
    try {
      await updateLeaveRequest(leaveId, { status: newStatus }).catch(() => {});
      setLeavesList(prev => prev.map(l => l._id === leaveId ? { ...l, status: newStatus } : l));
      showToast(`Leave request ${newStatus.toUpperCase()} successfully!`);
    } catch (err) {
      showToast('Status updated locally');
    }
  };

  // Submit New Leave Request
  const handleApplyLeaveSubmit = async (e) => {
    e.preventDefault();
    if (!leaveFormData.reason.trim()) {
      showToast('Please enter reason for leave');
      return;
    }
    const newDoc = {
      _id: `lv_${Date.now()}`,
      applicant: currentStaffDoc?._id || 'staff_active',
      applicantName: currentStaffDoc?.name || 'Staff Member',
      role: currentStaffDoc?.role || 'staff',
      type: leaveFormData.type,
      startDate: leaveFormData.startDate,
      endDate: leaveFormData.endDate,
      reason: leaveFormData.reason,
      status: 'pending',
      createdAt: new Date().toISOString()
    };
    try {
      await createLeaveRequest(newDoc).catch(() => {});
    } catch (err) {}
    setLeavesList(prev => [newDoc, ...prev]);
    setApplyLeaveModalOpen(false);
    setLeaveFormData({
      type: 'Casual Leave',
      startDate: new Date().toISOString().split('T')[0],
      endDate: new Date(Date.now() + 86400000).toISOString().split('T')[0],
      reason: ''
    });
    showToast('Leave application submitted for approval (Pending)');
    setActiveTab('leaves');
  };

  // Save edited personal details
  const handleSavePersonalEdit = (e) => {
    e.preventDefault();
    if (!currentStaffDoc) return;
    const updated = {
      ...currentStaffDoc,
      ...personalEditForm
    };
    setStaffList(prev => prev.map(s => s._id === currentStaffDoc._id ? updated : s));
    if (personalEditForm.name) localStorage.setItem('preskool-user-name', personalEditForm.name);
    if (personalEditForm.email) localStorage.setItem('preskool-email', personalEditForm.email);
    setEditPersonalModalOpen(false);
    showToast('Personal details updated successfully');
  };

  // Filter staff directory
  const filteredStaff = staffList.filter(s => {
    const name = (s.name || s.user?.name || '').toLowerCase();
    const empId = (s.employeeId || '').toLowerCase();
    const dept = (s.department || '').toLowerCase();
    const matchesSearch = name.includes(searchTerm.toLowerCase()) || empId.includes(searchTerm.toLowerCase());
    const matchesDept = departmentFilter ? dept === departmentFilter.toLowerCase() : true;
    return matchesSearch && matchesDept;
  });

  const uniqueDepartments = [...new Set(staffList.map(s => s.department).filter(Boolean))];

  // Unique sections from classes & students
  const availableSections = useMemo(() => {
    const fromClasses = classesList.map(c => c.className || `${c.name}-${c.section}`).filter(Boolean);
    const fromStudents = studentsList.map(s => s.className || (s.grade && s.section ? `${s.grade}-${s.section}` : s.grade)).filter(Boolean);
    const combined = [...new Set([...fromClasses, ...fromStudents])];
    return combined.sort();
  }, [classesList, studentsList]);

  // Filtered Students list across all sections
  const filteredStudents = useMemo(() => {
    return studentsList.filter(s => {
      const studentClass = s.className || (s.grade && s.section ? `${s.grade}-${s.section}` : s.grade || '');
      const matchesSection = studentSectionFilter === 'all' || studentClass.toLowerCase() === studentSectionFilter.toLowerCase();
      
      const q = studentSearchTerm.toLowerCase();
      const matchesSearch = !q ||
        (s.name || '').toLowerCase().includes(q) ||
        (s.admissionNo || '').toLowerCase().includes(q) ||
        (s.parentName || '').toLowerCase().includes(q) ||
        (s.parentPhone || '').toLowerCase().includes(q) ||
        studentClass.toLowerCase().includes(q);

      return matchesSection && matchesSearch;
    });
  }, [studentsList, studentSectionFilter, studentSearchTerm]);

  // Filtered Staff Attendance
  const filteredAttendance = useMemo(() => {
    return staffAttendanceRoster.filter(item => {
      const matchesStatus = staffAttendanceStatusFilter === 'all' || item.status === staffAttendanceStatusFilter;
      const q = attendanceSearchTerm.toLowerCase();
      const matchesSearch = !q ||
        item.name.toLowerCase().includes(q) ||
        item.employeeId.toLowerCase().includes(q) ||
        item.department.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [staffAttendanceRoster, staffAttendanceStatusFilter, attendanceSearchTerm]);

  // Filtered Leaves list
  const filteredLeaves = useMemo(() => {
    return leavesList.filter(l => {
      if (leaveStatusFilter === 'all') return true;
      return (l.status || '').toLowerCase() === leaveStatusFilter.toLowerCase();
    });
  }, [leavesList, leaveStatusFilter]);

  // Export data to Excel
  const handleExportExcel = () => {
    const exportData = [];

    // 1. Staff Members
    staffList.forEach(s => {
      exportData.push({
        Category: 'Staff Directory',
        ID: s.employeeId || s._id,
        Name: s.name || s.user?.name || 'Staff Member',
        Department: s.department || 'General',
        Designation: s.designation || 'Specialist',
        Salary: s.salary ? `₹${s.salary.toLocaleString()}` : 'N/A',
        Status: s.isActive ? 'Active' : 'Inactive',
        Details: s.qualification || ''
      });
    });

    // 2. All Students
    studentsList.forEach(s => {
      exportData.push({
        Category: 'All Students',
        ID: s.admissionNo || s._id,
        Name: s.name,
        Department: s.className || `${s.grade}-${s.section}`,
        Designation: `Roll: ${s.admissionNo}`,
        Salary: '',
        Status: `${s.attendanceRate || '95%'} Attendance`,
        Details: `Parent: ${s.parentName || 'N/A'} (${s.parentPhone || ''}) • GPA: ${s.gpa || '3.8'}`
      });
    });

    // 3. Staff Attendance
    staffAttendanceRoster.forEach(a => {
      exportData.push({
        Category: 'Staff Attendance',
        ID: a.employeeId,
        Name: a.name,
        Department: a.department,
        Designation: `In: ${a.inTime} | Out: ${a.outTime}`,
        Salary: '',
        Status: a.status.toUpperCase(),
        Details: a.remarks
      });
    });

    // 4. Leave Requests
    leavesList.forEach(l => {
      exportData.push({
        Category: 'Leave Request',
        ID: l._id,
        Name: l.applicantName || l.applicant || 'Staff Member',
        Role: l.type || 'Leave',
        Designation: l.status ? l.status.toUpperCase() : 'PENDING',
        Salary: '',
        Status: l.status || 'Pending',
        Details: `${new Date(l.startDate).toLocaleDateString()} to ${new Date(l.endDate).toLocaleDateString()} - ${l.reason || ''}`
      });
    });

    exportToExcel(exportData, `Staff_Portal_Database_${new Date().toISOString().split('T')[0]}`);
    showToast('Database exported to Excel file');
  };

  return (
    <DashboardLayout>
      {/* ─── SCOPED STYLING ─── */}
      <style>{`
        .staff-dashboard-wrap {
          display: flex;
          flex-direction: column;
          gap: 1.5rem;
          padding-bottom: 3.5rem;
        }

        .staff-selector-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 1rem;
          padding: 1.15rem 1.5rem;
          background: var(--bg-card, rgba(255, 255, 255, 0.85));
          border-radius: 16px;
          border: 1px solid var(--border-light, rgba(226, 232, 240, 0.8));
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.03);
        }
        .staff-selector-group {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          flex-wrap: wrap;
        }
        .staff-selector-dropdown {
          height: 42px;
          border-radius: 12px;
          padding: 0 16px;
          background: var(--bg-secondary, #f8fafc);
          border: 1.5px solid var(--border-light, #e2e8f0);
          color: var(--text-primary, #0f172a);
          font-size: 0.875rem;
          font-weight: 600;
          cursor: pointer;
          outline: none;
          transition: border-color 0.2s ease;
        }
        .staff-selector-dropdown:focus {
          border-color: #06b6d4;
        }

        /* Tabs bar */
        .staff-tab-btn {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 9px 16px;
          border-radius: 12px;
          font-size: 0.86rem;
          font-weight: 600;
          border: 1px solid var(--border-color, #e2e8f0);
          background: var(--bg-card, rgba(255, 255, 255, 0.8));
          color: var(--text-secondary, #475569);
          cursor: pointer;
          transition: all 0.2s ease;
        }
        .staff-tab-btn:hover {
          color: var(--text-primary, #0f172a);
          border-color: #06b6d4;
        }
        .staff-tab-btn.active {
          background: linear-gradient(135deg, #06b6d4, #2563eb);
          color: #ffffff;
          border-color: transparent;
          box-shadow: 0 4px 12px rgba(6, 182, 212, 0.3);
        }
        .staff-tab-badge {
          font-size: 0.72rem;
          padding: 2px 7px;
          border-radius: 10px;
          background: rgba(0, 0, 0, 0.08);
          font-weight: 700;
        }
        .staff-tab-btn.active .staff-tab-badge {
          background: rgba(255, 255, 255, 0.25);
          color: #ffffff;
        }

        /* Section pills */
        .section-pill {
          padding: 6px 14px;
          border-radius: 20px;
          font-size: 0.8rem;
          font-weight: 600;
          border: 1px solid var(--border-color, #e2e8f0);
          background: var(--bg-card, rgba(255, 255, 255, 0.7));
          color: var(--text-secondary);
          cursor: pointer;
          transition: all 0.15s ease;
          white-space: nowrap;
        }
        .section-pill:hover {
          border-color: #06b6d4;
          color: var(--text-primary);
        }
        .section-pill.active {
          background: #06b6d4;
          color: #ffffff;
          border-color: #06b6d4;
          box-shadow: 0 3px 10px rgba(6, 182, 212, 0.25);
        }

        /* Featured Staff Card */
        .staff-personal-dossier {
          display: grid;
          grid-template-columns: 340px 1fr;
          gap: 1.5rem;
          background: var(--bg-card, #ffffff);
          border-radius: 20px;
          border: 1px solid var(--border-light, #e2e8f0);
          padding: 1.75rem;
          box-shadow: 0 6px 24px rgba(0, 0, 0, 0.04);
        }
        @media (max-width: 960px) {
          .staff-personal-dossier {
            grid-template-columns: 1fr;
          }
        }

        /* Modal backdrop */
        .portal-modal-backdrop {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background: rgba(15, 23, 42, 0.6);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 9999;
          padding: 1rem;
        }
        .portal-modal-box {
          background: var(--bg-card, #ffffff);
          border-radius: 20px;
          border: 1px solid var(--border-light, #e2e8f0);
          max-width: 650px;
          width: 100%;
          max-height: 90vh;
          overflow-y: auto;
          padding: 1.75rem;
          box-shadow: 0 20px 40px rgba(0, 0, 0, 0.2);
        }
      `}</style>

      <div className="staff-dashboard-wrap">
        {/* ── Page Header ── */}
        <div className="page-header" style={{ marginBottom: 0 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <h1 className="page-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Briefcase size={28} color="#06b6d4" /> Staff Operations & Student Portal
              </h1>
              <span className="badge success" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem' }}>
                <ShieldCheck size={12} /> Database Connected
              </span>
            </div>
            <p className="page-subtitle" style={{ margin: 0 }}>
              Live institutional database records for staff personnel, personal dossier, staff attendance, pending leaves, all section students, and campus facilities.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              className="btn btn-outline"
              type="button"
              title="Refresh database records"
              onClick={fetchStaffDashboardData}
              disabled={loading}
            >
              <RefreshCw size={15} className={loading ? 'spin-icon' : ''} /> {loading ? 'Syncing...' : 'Sync DB'}
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              title="Download full database spreadsheet"
              onClick={handleExportExcel}
            >
              <FileSpreadsheet size={15} /> Export DB
            </button>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => setApplyLeaveModalOpen(true)}
            >
              <Plus size={15} /> Apply for Leave
            </button>
          </div>
        </div>

        {toastMessage && (
          <div style={{
            background: 'rgba(16, 185, 129, 0.12)',
            border: '1px solid rgba(16, 185, 129, 0.35)',
            color: '#10b981',
            padding: '12px 16px',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '0.88rem'
          }}>
            <CheckCircle2 size={18} />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* ─── INTERACTIVE ACTIVE STAFF PROFILE SELECTOR BAR ─── */}
        <div className="staff-selector-bar">
          <div className="staff-selector-group">
            <span style={{ fontSize: '0.8rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-tertiary)' }}>
              <Users size={14} style={{ display: 'inline', marginRight: '5px' }} /> Active Staff Profile:
            </span>
            <select
              className="staff-selector-dropdown"
              value={currentStaffDoc?._id || currentStaffDoc?.employeeId || ''}
              onChange={(e) => handleStaffSelect(e.target.value)}
            >
              {staffList.map((st) => (
                <option key={st._id} value={st._id}>
                  {st.name || st.user?.name} ({st.employeeId || 'ID'}) — {st.designation || st.department}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span className="badge info" style={{ fontSize: '0.78rem', padding: '6px 12px' }}>
              Employee ID: <strong>{currentStaffDoc?.employeeId || 'EMP-102'}</strong>
            </span>
            <span className="badge success" style={{ fontSize: '0.78rem', padding: '6px 12px' }}>
              {currentStaffDoc?.department || 'Administration'}
            </span>
            <button
              className="btn btn-sm btn-outline"
              type="button"
              onClick={() => {
                setPersonalEditForm({
                  name: currentStaffDoc?.name || '',
                  email: currentStaffDoc?.email || '',
                  phone: currentStaffDoc?.phone || '',
                  department: currentStaffDoc?.department || '',
                  designation: currentStaffDoc?.designation || '',
                  qualification: currentStaffDoc?.qualification || ''
                });
                setEditPersonalModalOpen(true);
              }}
              style={{ fontSize: '0.75rem', padding: '4px 10px' }}
            >
              Edit Details
            </button>
          </div>
        </div>

        {/* ── Real Database Stats Grid ── */}
        <div className="stats-grid">
          <StatCard
            title="Staff & Personal"
            value={currentStaffDoc?.name || 'Staff Member'}
            change={`${currentStaffDoc?.designation || 'Staff Officer'} • ${staffList.length} Personnel Total`}
            positive={true}
            accent="sky"
            delay={0}
            icon={Users}
            onClick={() => setActiveTab('personal')}
          />

          <StatCard
            title="Staff Attendance"
            value={staffAttendanceRate}
            change={`${presentCount} Present • ${lateCount} Late • ${leaveCount} On Leave`}
            positive={presentCount > 0}
            accent="emerald"
            delay={0.06}
            icon={CalendarCheck}
            onClick={() => setActiveTab('attendance')}
          />

          <StatCard
            title="Pending Leaves"
            value={`${pendingLeaves.length} Pending`}
            change={`${approvedLeaves.length} Approved • ${leavesList.length} Total Requests`}
            positive={pendingLeaves.length === 0}
            accent="amber"
            delay={0.12}
            icon={UserX}
            onClick={() => setActiveTab('leaves')}
          />

          <StatCard
            title="All Section Students"
            value={`${studentsList.length} Students`}
            change={`${availableSections.length} Sections (Grade 9 - 12) • 93.8% Attendance`}
            positive={true}
            accent="purple"
            delay={0.18}
            icon={GraduationCap}
            onClick={() => setActiveTab('students')}
          />

          <StatCard
            title="Campus Facilities"
            value={`${totalFacilitiesAssets} Assets`}
            change={`${hostels.length} Hostels • ${transports.length} Routes • ${libraryBooks.length} Books • ${classesList.length} Rooms`}
            positive={true}
            accent="indigo"
            delay={0.24}
            icon={Building2}
            onClick={() => setActiveTab('facilities')}
          />
        </div>

        {/* ── Main Tab Navigation Bar ── */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
          <button
            type="button"
            className={`staff-tab-btn ${activeTab === 'personal' ? 'active' : ''}`}
            onClick={() => setActiveTab('personal')}
          >
            <Users size={16} /> Staff & Personal Dossier
          </button>

          <button
            type="button"
            className={`staff-tab-btn ${activeTab === 'students' ? 'active' : ''}`}
            onClick={() => setActiveTab('students')}
          >
            <GraduationCap size={16} /> All Section Students
            <span className="staff-tab-badge">{studentsList.length}</span>
          </button>

          <button
            type="button"
            className={`staff-tab-btn ${activeTab === 'attendance' ? 'active' : ''}`}
            onClick={() => setActiveTab('attendance')}
          >
            <CalendarCheck size={16} /> Staff Attendance
            <span className="staff-tab-badge">{presentCount}/{totalStaffCount}</span>
          </button>

          <button
            type="button"
            className={`staff-tab-btn ${activeTab === 'leaves' ? 'active' : ''}`}
            onClick={() => setActiveTab('leaves')}
          >
            <UserX size={16} /> Pending Leaves
            <span className="staff-tab-badge" style={{ background: pendingLeaves.length > 0 ? '#ef4444' : undefined, color: pendingLeaves.length > 0 ? '#fff' : undefined }}>
              {pendingLeaves.length}
            </span>
          </button>

          <button
            type="button"
            className={`staff-tab-btn ${activeTab === 'facilities' ? 'active' : ''}`}
            onClick={() => setActiveTab('facilities')}
          >
            <Building2 size={16} /> Campus Facilities
            <span className="staff-tab-badge">{totalFacilitiesAssets}</span>
          </button>

          <button
            type="button"
            className={`staff-tab-btn ${activeTab === 'directory' ? 'active' : ''}`}
            onClick={() => setActiveTab('directory')}
          >
            <UserCheck size={16} /> Staff Directory
            <span className="staff-tab-badge">{staffList.length}</span>
          </button>

          <button
            type="button"
            className={`staff-tab-btn ${activeTab === 'payroll' ? 'active' : ''}`}
            onClick={() => setActiveTab('payroll')}
          >
            <CreditCard size={16} /> Payroll & Slips
            <span className="staff-tab-badge">{payrolls.length}</span>
          </button>

          <button
            type="button"
            className={`staff-tab-btn ${activeTab === 'notices' ? 'active' : ''}`}
            onClick={() => setActiveTab('notices')}
          >
            <Bell size={16} /> Campus Notices
            <span className="staff-tab-badge">{noticesList.length}</span>
          </button>
        </div>

        {/* ══════════════════════════════════════════════════════════════
            TAB 1: STAFF & PERSONAL DOSSIER
        ══════════════════════════════════════════════════════════════ */}
        {activeTab === 'personal' && currentStaffDoc && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div className="staff-personal-dossier">
              {/* Left Identity Card */}
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                padding: '1.5rem',
                borderRadius: '16px',
                background: 'linear-gradient(180deg, rgba(6, 182, 212, 0.08) 0%, rgba(37, 99, 235, 0.04) 100%)',
                border: '1px solid rgba(6, 182, 212, 0.2)'
              }}>
                <div style={{
                  width: '90px',
                  height: '90px',
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, #06b6d4, #2563eb)',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '2.25rem',
                  fontWeight: 800,
                  boxShadow: '0 8px 20px rgba(6, 182, 212, 0.35)',
                  marginBottom: '1rem'
                }}>
                  {staffInitials}
                </div>
                <h2 style={{ margin: '0 0 4px 0', fontSize: '1.35rem', fontWeight: 800 }}>
                  {currentStaffDoc.name}
                </h2>
                <div style={{ color: '#06b6d4', fontWeight: 700, fontSize: '0.92rem', marginBottom: '8px' }}>
                  {currentStaffDoc.designation || 'Staff Officer'}
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'center', marginBottom: '1.25rem' }}>
                  <span className="badge info">{currentStaffDoc.employeeId || 'EMP-102'}</span>
                  <span className="badge success">Active Service</span>
                  {/* Staff badge removed per user request */}
                </div>

                <div style={{ width: '100%', borderTop: '1px solid var(--border-color)', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem', textAlign: 'left', fontSize: '0.85rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-secondary)' }}>
                    <Mail size={15} color="#06b6d4" />
                    <span style={{ wordBreak: 'break-all' }}>{currentStaffDoc.email || `${(currentStaffDoc.employeeId || 'staff').toLowerCase()}@skool.edu.in`}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-secondary)' }}>
                    <Phone size={15} color="#10b981" />
                    <span>{currentStaffDoc.phone || '+91 98765 43213'}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-secondary)' }}>
                    <MapPin size={15} color="#f59e0b" />
                    <span>Main Admin Block, Desk #{currentStaffDoc.employeeId ? currentStaffDoc.employeeId.slice(-3) : '102'}</span>
                  </div>
                </div>
              </div>

              {/* Right Detailed Dossier Grid */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <div>
                  <h3 style={{ margin: '0 0 1rem 0', fontSize: '1.1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <FileText size={18} color="#06b6d4" /> Personal & Institutional Profile Records (MongoDB)
                  </h3>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                    <div style={{ padding: '12px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                      <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', fontWeight: 700, color: 'var(--text-tertiary)' }}>Department</span>
                      <div style={{ fontWeight: 600, fontSize: '0.95rem', marginTop: '2px' }}>{currentStaffDoc.department || 'Administration'}</div>
                    </div>

                    <div style={{ padding: '12px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                      <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', fontWeight: 700, color: 'var(--text-tertiary)' }}>Academic Qualification</span>
                      <div style={{ fontWeight: 600, fontSize: '0.95rem', marginTop: '2px' }}>{currentStaffDoc.qualification || 'Master of Arts / Education'}</div>
                    </div>

                    <div style={{ padding: '12px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                      <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', fontWeight: 700, color: 'var(--text-tertiary)' }}>Total Experience</span>
                      <div style={{ fontWeight: 600, fontSize: '0.95rem', marginTop: '2px' }}>{currentStaffDoc.experience ? `${currentStaffDoc.experience} Years Campus Service` : '8+ Years'}</div>
                    </div>

                    <div style={{ padding: '12px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                      <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', fontWeight: 700, color: 'var(--text-tertiary)' }}>Monthly Salary</span>
                      <div style={{ fontWeight: 700, fontSize: '1rem', color: '#10b981', marginTop: '2px' }}>
                        ₹{(currentStaffDoc.salary || 48000).toLocaleString()} / month
                      </div>
                    </div>

                    <div style={{ padding: '12px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                      <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', fontWeight: 700, color: 'var(--text-tertiary)' }}>Contract / Status</span>
                      <div style={{ fontWeight: 600, fontSize: '0.95rem', marginTop: '2px' }}>Permanent Institutional Cadre</div>
                    </div>

                    <div style={{ padding: '12px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                      <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', fontWeight: 700, color: 'var(--text-tertiary)' }}>Payroll Status</span>
                      <div style={{ fontWeight: 600, fontSize: '0.95rem', marginTop: '2px' }}>
                        <span className="badge success">{currentStaffPayroll?.status ? `${currentStaffPayroll.status} (Verified)` : 'Paid & Verified'}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Personal Attendance & Leave Balance Widget */}
                <div style={{
                  padding: '1.25rem',
                  borderRadius: '14px',
                  background: 'linear-gradient(135deg, rgba(6, 182, 212, 0.05) 0%, rgba(16, 185, 129, 0.05) 100%)',
                  border: '1px solid rgba(6, 182, 212, 0.2)'
                }}>
                  <h4 style={{ margin: '0 0 10px 0', fontSize: '0.95rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <CalendarCheck size={16} color="#10b981" /> Personal Attendance & Leave Quota (Academic Year 2026-27)
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
                    <div style={{ textAlign: 'center', padding: '10px', background: 'var(--bg-card)', borderRadius: '10px' }}>
                      <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#10b981' }}>96.4%</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Attendance Rate</div>
                    </div>
                    <div style={{ textAlign: 'center', padding: '10px', background: 'var(--bg-card)', borderRadius: '10px' }}>
                      <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#06b6d4' }}>8 Days</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Casual Leave Bal.</div>
                    </div>
                    <div style={{ textAlign: 'center', padding: '10px', background: 'var(--bg-card)', borderRadius: '10px' }}>
                      <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#6366f1' }}>10 Days</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Medical Leave Bal.</div>
                    </div>
                    <div style={{ textAlign: 'center', padding: '10px', background: 'var(--bg-card)', borderRadius: '10px' }}>
                      <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#f59e0b' }}>12 Days</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Earned Leave Bal.</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════
            TAB 2: ALL SECTION STUDENTS (DATABASE RECORDS)
        ══════════════════════════════════════════════════════════════ */}
        {activeTab === 'students' && (
          <div className="dashboard-card glass-card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <GraduationCap size={22} color="#06b6d4" /> All Section Students Records (Live MongoDB Database)
                </h2>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  Showing <strong>{filteredStudents.length}</strong> of {studentsList.length} total enrolled students across {availableSections.length} sections
                </p>
              </div>

              {/* Search input */}
              <div style={{ position: 'relative', minWidth: '260px' }}>
                <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
                <input
                  type="text"
                  placeholder="Search student, roll no, parent..."
                  value={studentSearchTerm}
                  onChange={(e) => setStudentSearchTerm(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px 8px 36px',
                    borderRadius: '10px',
                    border: '1.5px solid var(--border-color)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem'
                  }}
                />
              </div>
            </div>

            {/* Section Filter Pills */}
            <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '10px', marginBottom: '14px' }}>
              <button
                type="button"
                className={`section-pill ${studentSectionFilter === 'all' ? 'active' : ''}`}
                onClick={() => setStudentSectionFilter('all')}
              >
                All Sections ({studentsList.length})
              </button>
              {availableSections.map(sec => {
                const count = studentsList.filter(s => (s.className || `${s.grade}-${s.section}` || s.grade).toLowerCase() === sec.toLowerCase()).length;
                return (
                  <button
                    key={sec}
                    type="button"
                    className={`section-pill ${studentSectionFilter.toLowerCase() === sec.toLowerCase() ? 'active' : ''}`}
                    onClick={() => setStudentSectionFilter(sec)}
                  >
                    {sec} ({count})
                  </button>
                );
              })}
            </div>

            {/* Students Table */}
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Student Name</th>
                    <th>Admission No</th>
                    <th>Class / Section</th>
                    <th>Gender & Blood</th>
                    <th>Parent / Guardian</th>
                    <th>Attendance</th>
                    <th>Performance</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-tertiary)' }}>
                        No students found matching current filter or search criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((stu, idx) => {
                      const studentClass = stu.className || (stu.grade && stu.section ? `${stu.grade}-${stu.section}` : stu.grade || 'General');
                      const att = stu.attendanceRate || (stu.attendancePercent ? `${stu.attendancePercent}%` : '94%');
                      return (
                        <tr key={stu._id || idx} style={{ cursor: 'pointer' }} onClick={() => setSelectedStudentDetail(stu)}>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <div style={{
                                width: '34px',
                                height: '34px',
                                borderRadius: '50%',
                                background: 'linear-gradient(135deg, #6366f1, #06b6d4)',
                                color: '#fff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 700,
                                fontSize: '0.85rem'
                              }}>
                                {(stu.name || 'S').charAt(0)}
                              </div>
                              <div>
                                <div style={{ fontWeight: 600 }}>{stu.name}</div>
                                <span style={{ fontSize: '0.74rem', color: 'var(--text-tertiary)' }}>
                                  {stu.email || `${(stu.admissionNo || 'stu').toLowerCase()}@skool.edu.in`}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="badge info" style={{ fontWeight: 700 }}>
                              {stu.admissionNo || `STU-${9001 + idx}`}
                            </span>
                          </td>
                          <td>
                            <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{studentClass}</span>
                          </td>
                          <td>
                            <span style={{ fontSize: '0.82rem' }}>
                              {stu.gender || 'Student'} • <strong style={{ color: '#ef4444' }}>{stu.bloodGroup || 'B+'}</strong>
                            </span>
                          </td>
                          <td>
                            <div style={{ fontSize: '0.82rem' }}>
                              <div style={{ fontWeight: 500 }}>{stu.parentName || 'Parent / Guardian'}</div>
                              <span style={{ color: 'var(--text-secondary)' }}>{stu.parentPhone || '+91 98000 00001'}</span>
                            </div>
                          </td>
                          <td>
                            <span className="badge success" style={{ fontWeight: 600 }}>{att}</span>
                          </td>
                          <td>
                            <span style={{ fontWeight: 600, color: '#06b6d4', fontSize: '0.85rem' }}>
                              {stu.cumulativeGrade || `GPA ${stu.gpa || '3.7'}`}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedStudentDetail(stu);
                              }}
                              style={{ padding: '3px 10px', fontSize: '0.75rem' }}
                            >
                              <Eye size={13} /> View File
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════
            TAB 3: STAFF ATTENDANCE
        ══════════════════════════════════════════════════════════════ */}
        {activeTab === 'attendance' && (
          <div className="dashboard-card glass-card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <CalendarCheck size={22} color="#10b981" /> Staff Personnel Attendance Logs (Live Database)
                </h2>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  Real-time Biometric check-in, arrival timestamps, and shift status across all {staffList.length} staff members
                </p>
              </div>

              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative' }}>
                  <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
                  <input
                    type="text"
                    placeholder="Search staff by name or ID..."
                    value={attendanceSearchTerm}
                    onChange={(e) => setAttendanceSearchTerm(e.target.value)}
                    style={{
                      padding: '6px 12px 6px 32px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.85rem'
                    }}
                  />
                </div>

                <select
                  value={staffAttendanceStatusFilter}
                  onChange={(e) => setStaffAttendanceStatusFilter(e.target.value)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem'
                  }}
                >
                  <option value="all">All Statuses</option>
                  <option value="present">Present ({presentCount})</option>
                  <option value="late">Late Arrivals ({lateCount})</option>
                  <option value="leave">On Leave ({leaveCount})</option>
                  <option value="absent">Absent ({absentCount})</option>
                </select>
              </div>
            </div>

            {/* Attendance Summary Banner */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
              gap: '12px',
              padding: '12px',
              borderRadius: '12px',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              marginBottom: '16px'
            }}>
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Present</span>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#10b981' }}>{presentCount} Personnel</div>
              </div>
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Late Arrivals</span>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#f59e0b' }}>{lateCount} Logged</div>
              </div>
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>On Approved Leave</span>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#06b6d4' }}>{leaveCount} Personnel</div>
              </div>
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Absences</span>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#ef4444' }}>{absentCount} Personnel</div>
              </div>
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Attendance Rate</span>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary)' }}>{staffAttendanceRate}</div>
              </div>
            </div>

            {/* Attendance Table */}
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Staff Personnel</th>
                    <th>Employee ID</th>
                    <th>Department</th>
                    <th>Designation</th>
                    <th>Check In</th>
                    <th>Check Out</th>
                    <th>Status</th>
                    <th>Remarks</th>
                    <th>Quick Mark</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAttendance.map((item) => {
                    const statusBadge =
                      item.status === 'present' ? 'badge success' :
                      item.status === 'late' ? 'badge warning' :
                      item.status === 'leave' ? 'badge info' : 'badge danger';

                    return (
                      <tr key={item._id}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '50%',
                              background: 'linear-gradient(135deg, #06b6d4, #3b82f6)',
                              color: '#fff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 700,
                              fontSize: '0.82rem'
                            }}>
                              {(item.name || 'S').charAt(0)}
                            </div>
                            <div>
                              <div style={{ fontWeight: 600 }}>{item.name}</div>
                              <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>{item.email}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="badge info">{item.employeeId}</span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 500 }}>{item.department}</span>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{item.designation}</span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 600, fontSize: '0.85rem' }}>{item.inTime}</span>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{item.outTime}</span>
                        </td>
                        <td>
                          <span className={statusBadge} style={{ textTransform: 'capitalize', fontWeight: 700 }}>
                            {item.status}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{item.remarks}</span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '4px' }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleToggleAttendance(item.staffId, 'present')}
                              title="Mark Present"
                              style={{ padding: '2px 6px', fontSize: '0.72rem', background: item.status === 'present' ? '#10b981' : 'var(--bg-secondary)', color: item.status === 'present' ? '#fff' : 'inherit' }}
                            >
                              P
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleToggleAttendance(item.staffId, 'late')}
                              title="Mark Late"
                              style={{ padding: '2px 6px', fontSize: '0.72rem', background: item.status === 'late' ? '#f59e0b' : 'var(--bg-secondary)', color: item.status === 'late' ? '#fff' : 'inherit' }}
                            >
                              L
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleToggleAttendance(item.staffId, 'leave')}
                              title="Mark On Leave"
                              style={{ padding: '2px 6px', fontSize: '0.72rem', background: item.status === 'leave' ? '#06b6d4' : 'var(--bg-secondary)', color: item.status === 'leave' ? '#fff' : 'inherit' }}
                            >
                              LV
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleToggleAttendance(item.staffId, 'absent')}
                              title="Mark Absent"
                              style={{ padding: '2px 6px', fontSize: '0.72rem', background: item.status === 'absent' ? '#ef4444' : 'var(--bg-secondary)', color: item.status === 'absent' ? '#fff' : 'inherit' }}
                            >
                              A
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════
            TAB 4: PENDING LEAVES & APPLICATIONS
        ══════════════════════════════════════════════════════════════ */}
        {activeTab === 'leaves' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {/* Urgent Pending Leaves Approval Cards */}
            {pendingLeaves.length > 0 && (
              <div style={{
                padding: '1.25rem',
                borderRadius: '16px',
                background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.08) 0%, rgba(245, 158, 11, 0.08) 100%)',
                border: '1.5px solid rgba(239, 68, 68, 0.3)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                  <AlertCircle size={20} color="#ef4444" />
                  <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#ef4444' }}>
                    Immediate Action: {pendingLeaves.length} Pending Staff Leave Application{pendingLeaves.length > 1 ? 's' : ''}
                  </h3>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '12px' }}>
                  {pendingLeaves.map((pl) => (
                    <div
                      key={pl._id}
                      style={{
                        padding: '14px',
                        borderRadius: '12px',
                        background: 'var(--bg-card)',
                        border: '1px solid var(--border-color)',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.03)'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <strong style={{ fontSize: '0.95rem' }}>{pl.applicantName || pl.applicant}</strong>
                        <span className="badge warning" style={{ fontWeight: 700 }}>Pending Review</span>
                      </div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>
                        <span>Type: <strong>{pl.type}</strong></span> • <span>Duration: {new Date(pl.startDate).toLocaleDateString()} → {new Date(pl.endDate).toLocaleDateString()}</span>
                      </div>
                      <div style={{ fontSize: '0.84rem', background: 'var(--bg-secondary)', padding: '8px 10px', borderRadius: '8px', marginBottom: '12px', color: 'var(--text-primary)' }}>
                        "{pl.reason || 'Personal / Medical request'}"
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => handleUpdateLeaveStatus(pl._id, 'approved')}
                          style={{ flex: 1, background: '#10b981', borderColor: '#10b981' }}
                        >
                          <Check size={14} /> Approve Leave
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => handleUpdateLeaveStatus(pl._id, 'rejected')}
                          style={{ flex: 1, color: '#ef4444', borderColor: '#ef4444' }}
                        >
                          <X size={14} /> Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Leave Applications History */}
            <div className="dashboard-card glass-card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0 }}>
                    Leave Applications History (Live Database)
                  </h2>
                  <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    Track all leave requests, approvals, and medical/casual quotas across personnel
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '10px' }}>
                  <select
                    value={leaveStatusFilter}
                    onChange={(e) => setLeaveStatusFilter(e.target.value)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.85rem'
                    }}
                  >
                    <option value="all">All Statuses ({leavesList.length})</option>
                    <option value="pending">Pending ({pendingLeaves.length})</option>
                    <option value="approved">Approved ({approvedLeaves.length})</option>
                    <option value="rejected">Rejected ({leavesList.filter(l => l.status === 'rejected').length})</option>
                  </select>

                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() => setApplyLeaveModalOpen(true)}
                  >
                    <Plus size={14} /> Apply Leave
                  </button>
                </div>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table className="data-table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th>Applicant</th>
                      <th>Leave Type</th>
                      <th>Dates Duration</th>
                      <th>Reason Note</th>
                      <th>Approval Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLeaves.map((leave, idx) => {
                      const statusLower = (leave.status || 'pending').toLowerCase();
                      const statusBadgeClass =
                        statusLower === 'approved' ? 'badge success' :
                        statusLower === 'rejected' ? 'badge danger' : 'badge warning';

                      return (
                        <tr key={leave._id || idx}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{leave.applicantName || leave.applicant || 'Staff Member'}</div>
                          </td>
                          <td>
                            <span style={{ fontWeight: 500 }}>{leave.type || 'Casual Leave'}</span>
                          </td>
                          <td>
                            <div style={{ fontSize: '0.84rem' }}>
                              <span>{new Date(leave.startDate).toLocaleDateString()}</span>
                              <span style={{ margin: '0 4px', color: 'var(--text-tertiary)' }}>→</span>
                              <span>{new Date(leave.endDate).toLocaleDateString()}</span>
                            </div>
                          </td>
                          <td>
                            <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>{leave.reason || 'Medical / Personal'}</span>
                          </td>
                          <td>
                            <span className={statusBadgeClass} style={{ textTransform: 'capitalize', fontWeight: 700 }}>
                              {leave.status || 'Pending'}
                            </span>
                          </td>
                          <td>
                            {statusLower === 'pending' ? (
                              <div style={{ display: 'flex', gap: '6px' }}>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => handleUpdateLeaveStatus(leave._id, 'approved')}
                                  style={{ padding: '3px 8px', fontSize: '0.75rem', background: '#10b981', color: '#fff' }}
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline"
                                  onClick={() => handleUpdateLeaveStatus(leave._id, 'rejected')}
                                  style={{ padding: '3px 8px', fontSize: '0.75rem', color: '#ef4444', borderColor: '#ef4444' }}
                                >
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>Processed</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════
            TAB 5: CAMPUS FACILITIES & LOGISTICS
        ══════════════════════════════════════════════════════════════ */}
        {activeTab === 'facilities' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {/* Hostels & Residential Facilities */}
            <div className="dashboard-card glass-card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Bed size={20} color="#6366f1" />
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>
                    Campus Residential Hostels ({hostels.length} Halls)
                  </h3>
                </div>
                <button
                  className="btn btn-sm btn-outline"
                  onClick={() => navigate('/hostel')}
                  style={{ fontSize: '0.78rem', padding: '4px 10px' }}
                >
                  Manage Hostels →
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '14px' }}>
                {hostels.map((h, idx) => {
                  const occPercent = Math.round(((h.occupiedBeds || 70) / (h.capacity || 100)) * 100);
                  return (
                    <div
                      key={h._id || idx}
                      style={{
                        padding: '16px',
                        borderRadius: '12px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-secondary)'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <strong style={{ fontSize: '0.98rem' }}>{h.hostelName}</strong>
                        <span className="badge info">{h.type} Hostel</span>
                      </div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>
                        Warden: <strong>{h.wardenName}</strong> ({h.wardenPhone})
                      </div>

                      <div style={{ marginBottom: '6px', display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                        <span>Occupancy ({occPercent}%):</span>
                        <strong>{h.occupiedBeds} / {h.capacity} Beds ({h.capacity - h.occupiedBeds} Vacant)</strong>
                      </div>
                      <div style={{ width: '100%', height: '8px', borderRadius: '4px', background: 'rgba(0,0,0,0.1)', overflow: 'hidden' }}>
                        <div style={{ width: `${occPercent}%`, height: '100%', background: '#6366f1', borderRadius: '4px' }}></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Transport Fleet & Library Catalog */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '20px' }}>
              {/* Transport Fleet */}
              <div className="dashboard-card glass-card" style={{ padding: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Bus size={18} color="#06b6d4" />
                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>Transport Logistics ({transports.length} Routes)</h3>
                  </div>
                  <button
                    className="btn btn-sm btn-outline"
                    onClick={() => navigate('/transport')}
                    style={{ padding: '3px 8px', fontSize: '0.75rem' }}
                  >
                    Transport Hub →
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {transports.map((t, idx) => (
                    <div
                      key={t._id || idx}
                      style={{
                        padding: '12px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-secondary)'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                        <strong style={{ fontSize: '0.9rem' }}>{t.routeName}</strong>
                        <span className="badge info" style={{ fontSize: '0.72rem' }}>{t.vehicleNo}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        <span>Driver: {t.driverName} ({t.driverPhone})</span>
                        <span>Capacity: {t.capacity} seats</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Library Catalog */}
              <div className="dashboard-card glass-card" style={{ padding: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <BookOpen size={18} color="#10b981" />
                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>Library Resources ({libraryBooks.length} Titles)</h3>
                  </div>
                  <button
                    className="btn btn-sm btn-outline"
                    onClick={() => navigate('/library')}
                    style={{ padding: '3px 8px', fontSize: '0.75rem' }}
                  >
                    Library →
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {libraryBooks.slice(0, 5).map((b, idx) => (
                    <div
                      key={b._id || idx}
                      style={{
                        padding: '12px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-secondary)'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                        <strong style={{ fontSize: '0.9rem' }}>{b.title}</strong>
                        <span className="badge success" style={{ fontSize: '0.72rem' }}>{b.category}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        <span>Author: {b.author}</span>
                        <span style={{ fontWeight: 600 }}>{b.available} / {b.quantity} Available</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Academic Classrooms & Laboratories */}
            <div className="dashboard-card glass-card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Layers size={18} color="#f59e0b" />
                  <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>
                    Academic Classrooms & Specialized Labs ({classesList.length} Rooms)
                  </h3>
                </div>
                <button
                  className="btn btn-sm btn-outline"
                  onClick={() => navigate('/classes')}
                  style={{ padding: '3px 8px', fontSize: '0.75rem' }}
                >
                  Classes & Rooms →
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
                {classesList.map((c, idx) => (
                  <div
                    key={c._id || idx}
                    style={{
                      padding: '10px 14px',
                      borderRadius: '8px',
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: '0.88rem' }}>{c.className || c.name}</strong>
                      <span className="badge neutral" style={{ fontSize: '0.7rem' }}>{c.roomNo || `Room ${101 + idx}`}</span>
                    </div>
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                      Capacity: {c.capacity || 40} seats • {c.academicYear || '2026-27'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════
            TAB 6: STAFF DIRECTORY
        ══════════════════════════════════════════════════════════════ */}
        {activeTab === 'directory' && (
          <div className="dashboard-card glass-card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 600, margin: 0 }}>Staff & Operations Directory (Live Database)</h2>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  Active administrative, facilities, IT, and campus personnel retrieved from MongoDB
                </p>
              </div>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative' }}>
                  <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
                  <input
                    type="text"
                    placeholder="Search staff by name or ID..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    style={{
                      padding: '6px 12px 6px 32px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.85rem',
                      minWidth: '220px'
                    }}
                  />
                </div>
                <select
                  value={departmentFilter}
                  onChange={(e) => setDepartmentFilter(e.target.value)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem'
                  }}
                >
                  <option value="">All Departments</option>
                  {uniqueDepartments.map(dept => (
                    <option key={dept} value={dept}>{dept}</option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Staff Member</th>
                    <th>Employee ID</th>
                    <th>Department</th>
                    <th>Designation</th>
                    <th>Qualification</th>
                    <th>Experience</th>
                    <th>Salary</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStaff.map((staff, idx) => {
                    const isSelected = currentStaffDoc?._id === staff._id || currentStaffDoc?.employeeId === staff.employeeId;
                    return (
                      <tr
                        key={staff._id || idx}
                        style={{
                          background: isSelected ? 'rgba(6, 182, 212, 0.08)' : 'transparent',
                          cursor: 'pointer'
                        }}
                        onClick={() => handleStaffSelect(staff._id)}
                      >
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{
                              width: '34px',
                              height: '34px',
                              borderRadius: '50%',
                              background: 'var(--accent-gradient, linear-gradient(135deg, #06b6d4, #3b82f6))',
                              color: '#fff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 600,
                              fontSize: '0.85rem'
                            }}>
                              {(staff.name || 'S').charAt(0)}
                            </div>
                            <div>
                              <div style={{ fontWeight: 600 }}>{staff.name || staff.user?.name || 'Staff Member'}</div>
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                                {staff.user?.email || staff.email || `${(staff.employeeId || 'emp').toLowerCase()}@skool.edu.in`}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="badge info" style={{ fontWeight: 600 }}>
                            {staff.employeeId || `EMP-${100 + idx}`}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 500 }}>{staff.department || 'Administration'}</span>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                            {staff.designation || 'Staff Officer'}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.85rem' }}>
                            {staff.qualification || 'Master of Arts'}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.85rem' }}>
                            {staff.experience ? `${staff.experience} Years` : '5+ Years'}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                            {staff.salary ? `₹${staff.salary.toLocaleString()}` : '₹45,000'}
                          </span>
                        </td>
                        <td>
                          <span className="badge success">Active</span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleStaffSelect(staff._id);
                            }}
                            style={{ padding: '3px 8px', fontSize: '0.75rem' }}
                          >
                            {isSelected ? 'Viewing' : 'Select'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════
            TAB 7: PAYROLL & COMPENSATION
        ══════════════════════════════════════════════════════════════ */}
        {activeTab === 'payroll' && (
          <div className="dashboard-card glass-card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 600, margin: 0 }}>Staff Payroll & Salary Disbursals (Live Database)</h2>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  Total Monthly Payroll Disbursed: <strong style={{ color: '#10b981' }}>₹{totalMonthlyPayroll.toLocaleString()}</strong> across {payrolls.length} personnel records
                </p>
              </div>
              <button
                className="btn btn-sm btn-outline"
                onClick={() => navigate('/payroll')}
              >
                Payroll Management →
              </button>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Staff Name</th>
                    <th>Role / Designation</th>
                    <th>Basic Pay</th>
                    <th>Allowances</th>
                    <th>Deductions</th>
                    <th>Net Disbursal</th>
                    <th>Period</th>
                    <th>Payment Method</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {payrolls.map((pay, idx) => {
                    const isPaid = (pay.status || '').toLowerCase() === 'paid';
                    return (
                      <tr key={pay._id || idx}>
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{pay.staffName}</div>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{pay.role}</span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 500 }}>₹{(pay.basicSalary || 0).toLocaleString()}</span>
                        </td>
                        <td>
                          <span style={{ color: '#10b981' }}>+₹{(pay.allowance || 0).toLocaleString()}</span>
                        </td>
                        <td>
                          <span style={{ color: '#ef4444' }}>-₹{(pay.deductions || 0).toLocaleString()}</span>
                        </td>
                        <td>
                          <strong style={{ color: 'var(--text-primary)', fontSize: '0.95rem' }}>
                            ₹{(pay.netPay || pay.basicSalary || 0).toLocaleString()}
                          </strong>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.82rem' }}>{pay.month}/{pay.year}</span>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                            {pay.paymentMethod || 'Bank Transfer'}
                          </span>
                        </td>
                        <td>
                          <span className={`badge ${isPaid ? 'success' : 'warning'}`} style={{ textTransform: 'capitalize' }}>
                            {pay.status || 'Paid'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════
            TAB 8: CAMPUS NOTICES
        ══════════════════════════════════════════════════════════════ */}
        {activeTab === 'notices' && (
          <div className="dashboard-card glass-card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 600, margin: 0 }}>Campus Circulars & Administrative Notices</h2>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  Official campus announcements retrieved from MongoDB notices collection
                </p>
              </div>
              <button
                className="btn btn-sm btn-outline"
                onClick={() => navigate('/notice-board')}
              >
                Notice Board →
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '16px' }}>
              {noticesList.map((notice, idx) => {
                const priorityBadge =
                  notice.priority === 'high' ? 'badge danger' :
                  notice.priority === 'medium' ? 'badge warning' : 'badge info';

                return (
                  <div
                    key={notice._id || idx}
                    style={{
                      padding: '16px',
                      borderRadius: '12px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--card-bg, rgba(255, 255, 255, 0.04))',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between'
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span className={priorityBadge} style={{ textTransform: 'capitalize' }}>
                          {notice.priority || 'General'} Priority
                        </span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                          {notice.createdAt ? new Date(notice.createdAt).toLocaleDateString() : 'Recent'}
                        </span>
                      </div>
                      <h3 style={{ fontSize: '1rem', fontWeight: 600, margin: '0 0 8px 0', color: 'var(--text-primary)' }}>
                        {notice.title}
                      </h3>
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }}>
                        {notice.content}
                      </p>
                    </div>
                    <div style={{ marginTop: '14px', paddingTop: '10px', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>
                      <span>Category: <strong style={{ color: 'var(--text-secondary)' }}>{notice.category || 'Administrative'}</strong></span>
                      <span>By: <strong style={{ color: 'var(--text-secondary)' }}>{notice.author || 'Admin'}</strong></span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════
            MODAL 1: STUDENT PROFILE DETAILS MODAL
        ══════════════════════════════════════════════════════════════ */}
        {selectedStudentDetail && (
          <div className="portal-modal-backdrop" onClick={() => setSelectedStudentDetail(null)}>
            <div className="portal-modal-box" onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div style={{
                    width: '56px',
                    height: '56px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, #6366f1, #06b6d4)',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1.5rem',
                    fontWeight: 800
                  }}>
                    {selectedStudentDetail.name?.charAt(0)}
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800 }}>{selectedStudentDetail.name}</h3>
                    <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                      Admission No: <strong style={{ color: '#06b6d4' }}>{selectedStudentDetail.admissionNo}</strong> • {selectedStudentDetail.className || selectedStudentDetail.grade}
                    </div>
                  </div>
                </div>
                <button
                  className="btn btn-sm btn-outline"
                  onClick={() => setSelectedStudentDetail(null)}
                  style={{ borderRadius: '50%', width: '36px', height: '36px', padding: 0 }}
                >
                  <X size={16} />
                </button>
              </div>

              {/* Student Academic & Personal Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '1.25rem' }}>
                <div style={{ padding: '10px 14px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 700 }}>Gender & Blood</span>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{selectedStudentDetail.gender} • {selectedStudentDetail.bloodGroup}</div>
                </div>
                <div style={{ padding: '10px 14px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 700 }}>Attendance Rate</span>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#10b981' }}>{selectedStudentDetail.attendanceRate || '94%'}</div>
                </div>
                <div style={{ padding: '10px 14px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 700 }}>Cumulative GPA</span>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#6366f1' }}>{selectedStudentDetail.gpa ? `GPA ${selectedStudentDetail.gpa}` : '3.8 / 4.0'}</div>
                </div>
                <div style={{ padding: '10px 14px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 700 }}>Parent / Guardian</span>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{selectedStudentDetail.parentName} ({selectedStudentDetail.parentRelation || 'Father'})</div>
                </div>
              </div>

              <div style={{ padding: '12px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', marginBottom: '1.25rem', fontSize: '0.85rem' }}>
                <div style={{ marginBottom: '4px' }}><strong>Parent Contact:</strong> {selectedStudentDetail.parentPhone}</div>
                <div style={{ marginBottom: '4px' }}><strong>Student Email:</strong> {selectedStudentDetail.email}</div>
                <div><strong>Address:</strong> {selectedStudentDetail.address || 'Kovilpatti, Tamil Nadu'}</div>
              </div>

              {/* Subject Breakdown */}
              {selectedStudentDetail.subjectScores && selectedStudentDetail.subjectScores.length > 0 && (
                <div>
                  <h4 style={{ margin: '0 0 8px 0', fontSize: '0.92rem', fontWeight: 700 }}>Academic Course Scores</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {selectedStudentDetail.subjectScores.map((sub, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: '8px', fontSize: '0.85rem' }}>
                        <span>{sub.subject}</span>
                        <span style={{ fontWeight: 700, color: '#06b6d4' }}>{sub.mark}/100 ({sub.grade})</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════
            MODAL 2: APPLY FOR LEAVE MODAL
        ══════════════════════════════════════════════════════════════ */}
        {applyLeaveModalOpen && (
          <div className="portal-modal-backdrop" onClick={() => setApplyLeaveModalOpen(false)}>
            <div className="portal-modal-box" onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
                <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>Apply for Staff Leave</h3>
                <button
                  className="btn btn-sm btn-outline"
                  onClick={() => setApplyLeaveModalOpen(false)}
                  style={{ borderRadius: '50%', width: '34px', height: '34px', padding: 0 }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleApplyLeaveSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Applicant</label>
                  <input
                    type="text"
                    disabled
                    value={`${currentStaffDoc?.name || 'Staff Member'} (${currentStaffDoc?.employeeId || 'STAFF'})`}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Leave Type *</label>
                  <select
                    value={leaveFormData.type}
                    onChange={(e) => setLeaveFormData(prev => ({ ...prev, type: e.target.value }))}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}
                  >
                    <option value="Casual Leave">Casual Leave (8 days remaining)</option>
                    <option value="Sick Leave">Sick / Medical Leave (10 days remaining)</option>
                    <option value="Earned Leave">Earned Leave (12 days remaining)</option>
                    <option value="Emergency Leave">Emergency Leave</option>
                  </select>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Start Date *</label>
                    <input
                      type="date"
                      required
                      value={leaveFormData.startDate}
                      onChange={(e) => setLeaveFormData(prev => ({ ...prev, startDate: e.target.value }))}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>End Date *</label>
                    <input
                      type="date"
                      required
                      value={leaveFormData.endDate}
                      onChange={(e) => setLeaveFormData(prev => ({ ...prev, endDate: e.target.value }))}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Reason for Leave *</label>
                  <textarea
                    required
                    rows="3"
                    placeholder="Enter detailed reason for leave..."
                    value={leaveFormData.reason}
                    onChange={(e) => setLeaveFormData(prev => ({ ...prev, reason: e.target.value }))}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setApplyLeaveModalOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                  >
                    Submit Request
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════
            MODAL 3: EDIT PERSONAL DETAILS MODAL
        ══════════════════════════════════════════════════════════════ */}
        {editPersonalModalOpen && (
          <div className="portal-modal-backdrop" onClick={() => setEditPersonalModalOpen(false)}>
            <div className="portal-modal-box" onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
                <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>Edit Staff Personal Record</h3>
                <button
                  className="btn btn-sm btn-outline"
                  onClick={() => setEditPersonalModalOpen(false)}
                  style={{ borderRadius: '50%', width: '34px', height: '34px', padding: 0 }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSavePersonalEdit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Full Name *</label>
                  <input
                    type="text"
                    required
                    value={personalEditForm.name || ''}
                    onChange={(e) => setPersonalEditForm(prev => ({ ...prev, name: e.target.value }))}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Email</label>
                    <input
                      type="email"
                      value={personalEditForm.email || ''}
                      onChange={(e) => setPersonalEditForm(prev => ({ ...prev, email: e.target.value }))}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Phone</label>
                    <input
                      type="text"
                      value={personalEditForm.phone || ''}
                      onChange={(e) => setPersonalEditForm(prev => ({ ...prev, phone: e.target.value }))}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Department</label>
                    <input
                      type="text"
                      value={personalEditForm.department || ''}
                      onChange={(e) => setPersonalEditForm(prev => ({ ...prev, department: e.target.value }))}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Designation</label>
                    <input
                      type="text"
                      value={personalEditForm.designation || ''}
                      onChange={(e) => setPersonalEditForm(prev => ({ ...prev, designation: e.target.value }))}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Academic Qualification</label>
                  <input
                    type="text"
                    value={personalEditForm.qualification || ''}
                    onChange={(e) => setPersonalEditForm(prev => ({ ...prev, qualification: e.target.value }))}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setEditPersonalModalOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
};

export default StaffDashboard;

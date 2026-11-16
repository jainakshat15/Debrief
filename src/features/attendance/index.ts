import 'server-only';

/**
 * Public API of the attendance feature (server-side). Other features may import only from here and must list
 * `attendance` in manifest.dependsOn or check isEnabled() first.
 */
export { manifest } from './manifest';
export { computeAttendanceJob } from './jobs';
export { computeAttendance } from './server/compute';
export {
  attendanceByClass,
  batchAttendanceRate,
  getMyAttendance,
  getTeacherAttendance,
  setAttendanceStatus,
  type AttendanceRowView,
  type TeacherAttendanceData,
} from './server/service';
export { attendanceRate, matchParticipants, nameSimilarity } from './server/matching';

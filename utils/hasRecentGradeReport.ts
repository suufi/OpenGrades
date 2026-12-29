/**
 * Check if a user has uploaded a grade report within the specified period
 * @param lastGradeReportUpload - The date of the user's last grade report upload
 * @param months - Number of months to check (default: 4)
 * @returns true if the user has a recent grade report upload
 */
export function hasRecentGradeReport(
    lastGradeReportUpload: Date | null | undefined,
    months: number = 4
): boolean {
    if (!lastGradeReportUpload) return false

    const cutoffMs = months * 30 * 24 * 60 * 60 * 1000
    const timeSinceUpload = Date.now() - new Date(lastGradeReportUpload).getTime()

    return timeSinceUpload < cutoffMs
}

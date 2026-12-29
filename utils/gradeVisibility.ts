export const MIN_GRADES_TO_SHOW = 4

export function hasEnoughGrades(count: number, trustLevel: number | undefined): boolean {
    return count >= MIN_GRADES_TO_SHOW || trustLevel >= 2
}

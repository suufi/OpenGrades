import fs from 'fs'

export interface UploadedFile {
    filepath: string
    originalFilename?: string | null
}

type UploadedFiles = Record<string, UploadedFile | UploadedFile[] | undefined>

/** Delete everything a request saved to disk. */
export function deleteUploadedFiles(files: UploadedFiles): void {
    for (const { filepath } of Object.values(files).flatMap((entry) => entry ?? [])) {
        try {
            fs.rmSync(filepath, { force: true })
        } catch (error) {
            console.error('Could not delete an uploaded file:', error)
        }
    }
}

/**
 * Read the uploaded file in `field` into memory and delete everything the
 * request saved to disk, even when reading fails.
 */
export function takeUploadedFile(
    files: UploadedFiles,
    field: string
): { name: string; buffer: Buffer } | null {
    try {
        const file = [files[field] ?? []].flat()[0]
        if (!file) return null
        return { name: file.originalFilename ?? '', buffer: fs.readFileSync(file.filepath) }
    } finally {
        deleteUploadedFiles(files)
    }
}

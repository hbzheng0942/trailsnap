import { useCallback } from 'react'
import { useStore } from '../store'
import { parseFile } from '../parsers'
import type { ActivityRecord } from '../types/activitySet'
import { inferMultiActivityType } from '../lib/sportType'
import { hashFile } from '../lib/cloud/serialize'

interface UseFileUploadOptions {
  /** Called after a file is successfully parsed. Caller decides navigation. */
  onSuccess?: () => void
  /** Called after a multi-file batch is parsed (at least one succeeded). */
  onMultiSuccess?: () => void
  /** Upload source used to decide default style behavior after parse. */
  source?: 'local_upload' | 'preset_card' | 'platform_import'
}

const ACCEPT = '.gpx,.fit,.tcx,.kml,.xml'

export function useFileUpload({
  onSuccess,
  onMultiSuccess,
  source = 'local_upload',
}: UseFileUploadOptions = {}) {
  const setActivity = useStore((s) => s.setActivity)
  const setActivityFile = useStore((s) => s.setActivityFile)
  const setLoading = useStore((s) => s.setLoading)
  const setParseError = useStore((s) => s.setParseError)
  const setActivitySet = useStore((s) => s.setActivitySet)
  const addActivitiesToSet = useStore((s) => s.addActivitiesToSet)
  const setParseProgress = useStore((s) => s.setParseProgress)
  const uploadMode = useStore((s) => s.uploadMode)
  const sportType = useStore((s) => s.sportType)
  const sportTypeExplicit = useStore((s) => s.sportTypeExplicit)
  const setStylePreset = useStore((s) => s.setStylePreset)
  const fallbackSportType = sportTypeExplicit ? sportType : undefined

  // Single-file: parse → setActivity. State is ephemeral until the user signs in.
  const handleFile = useCallback(
    async (file: File) => {
      setLoading(true)
      setParseError(null)
      try {
        const data = await parseFile(file, { fallbackSportType })
        setActivity(data)
        if (source !== 'preset_card') {
          setStylePreset('midnight')
        }
        // Keep the raw File around so a later Export can persist it to cloud
        // storage without re-asking the user to upload.
        try {
          const hash = await hashFile(file)
          setActivityFile(file, hash)
        } catch {
          setActivityFile(file, null)
        }
        onSuccess?.()
      } catch (err) {
        setParseError(err instanceof Error ? err.message : 'Failed to parse file')
        setLoading(false)
      }
    },
    [fallbackSportType, onSuccess, setActivity, setActivityFile, setLoading, setParseError, setStylePreset, source],
  )

  // Multi-file: parallel parse, errored files retained in the set.
  // `options.append` merges into the existing ActivitySet rather than replacing.
  const handleFiles = useCallback(
    async (files: File[], options: { append?: boolean } = {}) => {
      if (files.length === 0) return

      setParseError(null)
      setLoading(true)
      setParseProgress({ done: 0, total: files.length })

      let done = 0
      const results: ActivityRecord[] = []
      // Parse in small batches to bound peak memory for a full year of FIT files.
      for (let i = 0; i < files.length; i += 4) {
        const batch = await Promise.all(files.slice(i, i + 4).map(async (file) => {
          const fallbackId = `${file.name}-${file.size}-${file.lastModified}`
          try {
            const [data, hash] = await Promise.all([
              parseFile(file, { fallbackSportType }),
              hashFile(file).catch(() => fallbackId),
            ])
            done += 1
            setParseProgress({ done, total: files.length })
            const record: ActivityRecord = {
              id: hash,
              fileName: file.name,
              data,
              activityType: inferMultiActivityType(data.sportHint, fallbackSportType),
              startTime: data.summary.startTime || new Date(file.lastModified).toISOString(),
              file,
            }
            return record
          } catch (err) {
            done += 1
            setParseProgress({ done, total: files.length })
            const record: ActivityRecord = {
              id: fallbackId,
              fileName: file.name,
              data: null,
              activityType: 'other',
              startTime: new Date(file.lastModified).toISOString(),
              parseError: err instanceof Error ? err.message : 'Parse failed',
            }
            return record
          }
        }))
        results.push(...batch)
      }

      const anySuccess = results.some((r) => !r.parseError && r.data)
      if (!anySuccess) {
        setParseError(`All ${files.length} file(s) failed to parse.`)
        setLoading(false)
        setParseProgress(null)
        return
      }

      if (options.append) {
        addActivitiesToSet(results)
      } else {
        setActivitySet(results)
        if (source !== 'preset_card') {
          setStylePreset('midnight')
        }
      }
      setLoading(false)
      setParseProgress(null)
      onMultiSuccess?.()
    },
    [
      onMultiSuccess,
      setActivitySet,
      addActivitiesToSet,
      setLoading,
      setParseError,
      setParseProgress,
      fallbackSportType,
      setStylePreset,
      source,
    ],
  )

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      const files = Array.from(e.dataTransfer.files)
      if (files.length === 0) return
      if (uploadMode === 'single') {
        if (files.length > 1) {
          setParseError('Switch to Multi-Activity mode to upload multiple files.')
          return
        }
        handleFile(files[0])
      } else {
        handleFiles(files)
      }
    },
    [handleFile, handleFiles, uploadMode, setParseError],
  )

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
  }, [])

  const handleClick = useCallback(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = ACCEPT
    input.multiple = uploadMode === 'multi'
    input.onchange = (e) => {
      const files = Array.from((e.target as HTMLInputElement).files ?? [])
      if (files.length === 0) return
      if (uploadMode === 'single') handleFile(files[0])
      else handleFiles(files)
    }
    input.click()
  }, [handleFile, handleFiles, uploadMode])

  return { handleFile, handleFiles, handleDrop, handleDragOver, handleClick }
}

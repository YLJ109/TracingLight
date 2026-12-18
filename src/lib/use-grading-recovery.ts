'use client';

import { localMessage } from '@/i18n/locale';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { observeActive } from './grading-job-client';

export function useGradingRecovery(refresh: () => void, assignmentId?: number, studentId?: number) {
  const [remaining, setRemaining] = useState(0);
  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);
  useEffect(() => {
    setRemaining(0);
    if (assignmentId === 0 || studentId === 0) return;
    const controller = new AbortController();
    let previous = 0;
    void observeActive(controller.signal, jobs => {
      const count = jobs.filter(job =>
        (assignmentId === undefined || job.assignmentId === assignmentId) &&
        (studentId === undefined || job.studentId === studentId)).length;
      setRemaining(count);
      if (previous && !count) refreshRef.current();
      previous = count;
      return !count;
    }).catch(error => {
      if (controller.signal.aborted) return;
      setRemaining(0);
      toast.error(localMessage(error.message));
    });
    return () => controller.abort();
  }, [assignmentId, studentId]);
  return remaining;
}

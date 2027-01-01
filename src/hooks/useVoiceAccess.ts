import { useCallback, useEffect, useState } from 'react';
import { fetchVoiceState, VoiceLists } from '../services/voiceChat';

/**
 * Asks the server whether this account has the private voice chat. For everybody else the answer is a plain 404,
 * so `enabled` stays false and nothing about the feature is ever rendered.
 */
export function useVoiceAccess(username?: string | null) {
  const [lists, setLists] = useState<VoiceLists | null>(null);

  const refresh = useCallback(async () => {
    if (!username) {
      setLists(null);
      return;
    }
    setLists(await fetchVoiceState(username));
  }, [username]);

  useEffect(() => {
    void refresh();
    const onChange = () => void refresh();
    window.addEventListener('fatteshha:voice-changed', onChange);
    window.addEventListener('fatteshha:app-resumed', onChange);
    return () => {
      window.removeEventListener('fatteshha:voice-changed', onChange);
      window.removeEventListener('fatteshha:app-resumed', onChange);
    };
  }, [refresh]);

  return { enabled: lists !== null, peers: lists?.peers || [], refresh };
}

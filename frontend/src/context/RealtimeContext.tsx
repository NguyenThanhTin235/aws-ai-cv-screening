import React, { createContext, useCallback, useContext, useMemo, useRef } from 'react';
import { useAuth } from './AuthContext';
import {
  useWebSocketNotifications,
  type WsConnectionStatus
} from '../hooks/useWebSocketNotifications';
import type { WsApplicationStatusEvent } from '../types';

type Listener = (event: WsApplicationStatusEvent) => void;

interface RealtimeContextValue {
  connectionStatus: WsConnectionStatus;
  subscribe: (listener: Listener) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  connectionStatus: 'disabled',
  subscribe: () => () => {}
});

export const RealtimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token } = useAuth();
  const listenersRef = useRef<Set<Listener>>(new Set());

  const handleEvent = useCallback((event: WsApplicationStatusEvent) => {
    listenersRef.current.forEach((fn) => {
      try {
        fn(event);
      } catch {
        // Isolate subscriber errors
      }
    });
  }, []);

  const connectionStatus = useWebSocketNotifications({ token, onEvent: handleEvent });

  const subscribe = useCallback((listener: Listener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const value = useMemo(() => ({ connectionStatus, subscribe }), [connectionStatus, subscribe]);

  return (
    <RealtimeContext.Provider value={value}>
      {children}
    </RealtimeContext.Provider>
  );
};

export const useRealtime = () => useContext(RealtimeContext);

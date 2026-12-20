import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { useRealtime } from './RealtimeContext';
import { api } from '../services/api';
import type { NotificationItem, NotificationPreferences } from '../types';

const DEFAULT_PREFERENCES: NotificationPreferences = {
  emailEnabled: true,
  inAppEnabled: true,
  channels: {
    applicationUpdates: true,
    interviewAlerts: true,
    jobModeration: true,
    systemAlerts: true
  }
};

interface NotificationContextValue {
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  selectedNotification: NotificationItem | null;
  preferences: NotificationPreferences;
  refreshNotifications: () => Promise<void>;
  openNotification: (item: NotificationItem) => Promise<void>;
  closeNotification: () => void;
  markAllRead: () => Promise<void>;
  savePreferences: (next: Omit<NotificationPreferences, 'updatedAt'>) => Promise<NotificationPreferences>;
}

const NotificationContext = createContext<NotificationContextValue>({
  notifications: [],
  unreadCount: 0,
  loading: false,
  selectedNotification: null,
  preferences: DEFAULT_PREFERENCES,
  refreshNotifications: async () => {},
  openNotification: async () => {},
  closeNotification: () => {},
  markAllRead: async () => {},
  savePreferences: async () => DEFAULT_PREFERENCES
});

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, user } = useAuth();
  const { subscribe } = useRealtime();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selectedNotification, setSelectedNotification] = useState<NotificationItem | null>(null);
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_PREFERENCES);

  const refreshNotifications = useCallback(async () => {
    if (!isAuthenticated) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    setLoading(true);
    try {
      const [listRes, prefsRes] = await Promise.all([
        api.getNotifications({ limit: 50 }),
        api.getNotificationPreferences().catch(() => DEFAULT_PREFERENCES)
      ]);
      setNotifications(Array.isArray(listRes.items) ? listRes.items : []);
      setUnreadCount(typeof listRes.unreadCount === 'number' ? listRes.unreadCount : 0);
      if (prefsRes) setPreferences(prefsRes);
    } catch {
      // Keep existing state on transient error
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated && user?.id) {
      refreshNotifications();
    } else {
      setNotifications([]);
      setUnreadCount(0);
      setSelectedNotification(null);
    }
  }, [isAuthenticated, user?.id, refreshNotifications]);

  useEffect(() => {
    const unsub = subscribe((event) => {
      if (event.type === 'NOTIFICATION_CREATED' && event.notification) {
        const incoming = event.notification;
        setNotifications((prev) => {
          if (prev.some((n) => n.notificationId === incoming.notificationId)) return prev;
          return [incoming, ...prev];
        });
        if (!incoming.isRead) {
          setUnreadCount((c) => c + 1);
        }
      }
    });
    return unsub;
  }, [subscribe]);

  const openNotification = useCallback(async (item: NotificationItem) => {
    setSelectedNotification(item);
    if (!item.isRead) {
      const now = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) =>
          n.notificationId === item.notificationId ? { ...n, isRead: true, readAt: now } : n
        )
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      setSelectedNotification({ ...item, isRead: true, readAt: now });
      try {
        await api.markNotificationRead(item.notificationId);
      } catch {
        // Optimistic state already updated
      }
    }
  }, []);

  const closeNotification = useCallback(() => {
    setSelectedNotification(null);
  }, []);

  const markAllRead = useCallback(async () => {
    const now = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt || now })));
    setUnreadCount(0);
    try {
      await api.markAllNotificationsRead();
    } catch {
      await refreshNotifications();
    }
  }, [refreshNotifications]);

  const savePreferences = useCallback(async (next: Omit<NotificationPreferences, 'updatedAt'>) => {
    const saved = await api.updateNotificationPreferences(next);
    setPreferences(saved);
    return saved;
  }, []);

  const value = useMemo(
    () => ({
      notifications,
      unreadCount,
      loading,
      selectedNotification,
      preferences,
      refreshNotifications,
      openNotification,
      closeNotification,
      markAllRead,
      savePreferences
    }),
    [
      notifications,
      unreadCount,
      loading,
      selectedNotification,
      preferences,
      refreshNotifications,
      openNotification,
      closeNotification,
      markAllRead,
      savePreferences
    ]
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
};

export const useNotifications = () => useContext(NotificationContext);

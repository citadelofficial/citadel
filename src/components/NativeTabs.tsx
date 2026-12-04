import React, { useMemo } from 'react';
import TabView from 'react-native-bottom-tabs';
import { fonts } from '../theme';
import { select } from '../utils/haptics';
import { useActiveTask } from '../lib/activeTaskStore';
import { TaskAccessory } from './TaskAccessory';

const TAB_ACTIVE_TINT = '#730A0A';

export type TabScreen = 'home' | 'course-detail' | 'scan' | 'friends' | 'files' | 'search';
export type TabKey = 'home' | 'scan' | 'people' | 'files' | 'search';

export const isTabScreen = (screen: string): screen is TabScreen =>
  screen === 'home' ||
  screen === 'course-detail' ||
  screen === 'scan' ||
  screen === 'friends' ||
  screen === 'files' ||
  screen === 'search';

const indexFor = (s: TabScreen) =>
  s === 'scan' ? 1 : s === 'friends' ? 2 : s === 'files' ? 3 : s === 'search' ? 4 : 0;

const keyFor = (s: TabScreen): TabKey =>
  s === 'scan'
    ? 'scan'
    : s === 'friends'
      ? 'people'
      : s === 'files'
        ? 'files'
        : s === 'search'
          ? 'search'
          : 'home';

interface Props {
  currentScreen: TabScreen;
  unreadMessageCount: number;
  tutorialStep: number;
  onHome: () => void;
  onScan: () => void;
  onPeople: () => void;
  onFiles: () => void;
  onSearch: () => void;
  renderTabContent: (key: TabKey) => React.ReactNode;
}

export function NativeTabs({
  currentScreen,
  unreadMessageCount,
  tutorialStep,
  onHome,
  onScan,
  onPeople,
  onFiles,
  onSearch,
  renderTabContent,
}: Props) {
  const activeTabKey = keyFor(currentScreen);
  const activeTask = useActiveTask();

  const routes = useMemo(
    () => [
      {
        key: 'home',
        title: 'Home',
        focusedIcon: { sfSymbol: 'house.fill' as const },
        badge: tutorialStep === 1 || tutorialStep === 2 ? ' ' : undefined,
      },
      {
        key: 'scan',
        title: 'Scan',
        focusedIcon: { sfSymbol: 'doc.text.viewfinder' as const },
        badge: tutorialStep === 4 ? ' ' : undefined,
      },
      {
        key: 'people',
        title: 'People',
        focusedIcon: { sfSymbol: 'person.2.fill' as const },
        badge:
          tutorialStep === 5 || tutorialStep === 6
            ? ' '
            : unreadMessageCount > 0
              ? String(unreadMessageCount)
              : undefined,
      },
      {
        key: 'files',
        title: 'Files',
        focusedIcon: { sfSymbol: 'folder.fill' as const },
        badge: tutorialStep === 3 ? ' ' : undefined,
      },
      {
        key: 'search',
        title: 'Search',
        focusedIcon: { sfSymbol: 'magnifyingglass' as const },
        role: 'search' as const,
      },
    ],
    [unreadMessageCount, tutorialStep]
  );

  return (
    <TabView
      navigationState={{ index: indexFor(currentScreen), routes }}
      onIndexChange={(i) => {
        select();
        if (i === 0) onHome();
        else if (i === 1) onScan();
        else if (i === 2) onPeople();
        else if (i === 3) onFiles();
        else if (i === 4) onSearch();
      }}
      renderScene={({ route }) =>
        route.key === activeTabKey ? renderTabContent(route.key as TabKey) : null
      }
      renderBottomAccessoryView={
        activeTask ? ({ placement }) => <TaskAccessory placement={placement} /> : undefined
      }
      getLazy={() => false}
      labeled
      hapticFeedbackEnabled
      tabBarActiveTintColor={TAB_ACTIVE_TINT}
      minimizeBehavior="onScrollDown"
      tabLabelStyle={{ fontFamily: fonts.medium }}
    />
  );
}

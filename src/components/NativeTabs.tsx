import React, { useMemo } from 'react';
import TabView from 'react-native-bottom-tabs';
import { colors, fonts } from '../theme';
import { select } from '../utils/haptics';

export type TabScreen = 'home' | 'course-detail' | 'scan' | 'friends' | 'files';
export type TabKey = 'home' | 'scan' | 'people' | 'files';

export const isTabScreen = (screen: string): screen is TabScreen =>
  screen === 'home' ||
  screen === 'course-detail' ||
  screen === 'scan' ||
  screen === 'friends' ||
  screen === 'files';

const indexFor = (s: TabScreen) =>
  s === 'scan' ? 1 : s === 'friends' ? 2 : s === 'files' ? 3 : 0;

const keyFor = (s: TabScreen): TabKey =>
  s === 'scan' ? 'scan' : s === 'friends' ? 'people' : s === 'files' ? 'files' : 'home';

interface Props {
  currentScreen: TabScreen;
  unreadMessageCount: number;
  tutorialStep: number;
  onHome: () => void;
  onScan: () => void;
  onPeople: () => void;
  onFiles: () => void;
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
  renderTabContent,
}: Props) {
  const activeTabKey = keyFor(currentScreen);

  const routes = useMemo(
    () => [
      { key: 'home', title: 'Home', focusedIcon: { sfSymbol: 'house.fill' as const } },
      {
        key: 'scan',
        title: 'Scan',
        focusedIcon: { sfSymbol: 'camera.fill' as const },
        badge: tutorialStep === 4 ? ' ' : undefined,
      },
      {
        key: 'people',
        title: 'People',
        focusedIcon: { sfSymbol: 'person.2.fill' as const },
        badge:
          unreadMessageCount > 0
            ? String(Math.min(unreadMessageCount, 99))
            : tutorialStep === 5
              ? ' '
              : undefined,
      },
      {
        key: 'files',
        title: 'Files',
        focusedIcon: { sfSymbol: 'folder.fill' as const },
        badge: tutorialStep === 3 ? ' ' : undefined,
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
      }}
      renderScene={({ route }) =>
        route.key === activeTabKey ? renderTabContent(route.key as TabKey) : null
      }
      getLazy={() => false}
      labeled
      hapticFeedbackEnabled
      tabBarActiveTintColor={colors.maroon}
      minimizeBehavior="onScrollDown"
      tabLabelStyle={{ fontFamily: fonts.medium }}
    />
  );
}

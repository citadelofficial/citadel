import React, { useEffect, useState } from 'react';
import WelcomeScreen from '../components/WelcomeScreen';
import OnboardingDarkSteps from '../components/OnboardingDarkSteps';
import { DEFAULT_AVATAR_COLOR } from '../lib/pickAvatar';
import { supabase } from '../lib/supabase';
import { containsObjectionableContent } from '../lib/contentFilter';

export interface OnboardingResultData {
  name: string;
  username: string;
  grade: string;
  schools: string[];
  photoUri?: string | null;
  avatarColor?: string;
}

interface Props {
  onGetStarted: (userData: OnboardingResultData) => void;
  onSignIn?: () => void;
  initialData?: Partial<OnboardingResultData>;
  initialStep?: number;
}

const TOTAL_STEPS = 5;

export function OnboardingScreen({ onGetStarted, onSignIn, initialData, initialStep }: Props) {
  const [step, setStep] = useState(initialStep ?? 0);
  const [name, setName] = useState(initialData?.name ?? '');
  const [username, setUsername] = useState(initialData?.username ?? '');
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [grade, setGrade] = useState(initialData?.grade ?? '');
  const [selectedSchools, setSelectedSchools] = useState<string[]>(initialData?.schools ?? []);
  const [photoUri, setPhotoUri] = useState<string | null>(initialData?.photoUri ?? null);
  const [avatarColor, setAvatarColor] = useState<string>(initialData?.avatarColor ?? DEFAULT_AVATAR_COLOR);

  useEffect(() => {
    const clean = username.trim().toLowerCase();
    if (!clean || clean.length < 3 || !/^[a-z0-9_.]+$/.test(clean) || containsObjectionableContent(clean)) {
      setUsernameStatus('idle');
      return;
    }

    setUsernameStatus('checking');
    const timer = setTimeout(async () => {
      try {
        const { data, error } = await supabase.rpc('username_available', {
          check_username: clean,
        });
        if (error) {
          setUsernameStatus('idle');
        } else {
          setUsernameStatus(data ? 'available' : 'taken');
        }
      } catch {
        setUsernameStatus('idle');
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [username]);

  const finishOnboarding = () => {
    onGetStarted({
      name: name.trim(),
      username: username.trim().toLowerCase(),
      grade,
      schools: selectedSchools,
      photoUri,
      avatarColor,
    });
  };

  const goNext = () => {
    if (step === TOTAL_STEPS) {
      finishOnboarding();
    } else {
      setStep((s) => s + 1);
    }
  };

  const goBack = () => setStep((s) => Math.max(0, s - 1));

  const canProceed = () => {
    if (step === 0) return true;
    if (step === 1) return name.trim().length > 0 && !containsObjectionableContent(name);
    if (step === 2) return username.trim().length >= 3 && usernameStatus === 'available' && !containsObjectionableContent(username);
    if (step === 3) return grade.length > 0;
    if (step === 4) return selectedSchools.length > 0;
    if (step === 5) return true;
    return false;
  };

  if (step === 0) {
    return (
      <WelcomeScreen
        onContinue={() => setStep(1)}
        onSignIn={onSignIn}
      />
    );
  }

  return (
    <OnboardingDarkSteps
      step={step}
      name={name}
      onChangeName={setName}
      username={username}
      onChangeUsername={setUsername}
      usernameStatus={usernameStatus}
      grade={grade}
      onSelectGrade={setGrade}
      selectedSchools={selectedSchools}
      onChangeSchools={setSelectedSchools}
      photoUri={photoUri}
      onChangePhotoUri={setPhotoUri}
      avatarColor={avatarColor}
      onChangeAvatarColor={setAvatarColor}
      canProceed={canProceed()}
      onNext={goNext}
      onBack={goBack}
      onFinish={finishOnboarding}
    />
  );
}

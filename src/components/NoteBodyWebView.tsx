import React, { useMemo, useState } from 'react';
import { Linking, StyleSheet, useColorScheme, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { buildNoteDocumentHtml } from '../lib/noteHtml';
import { colors } from '../theme';

interface NoteBodyWebViewProps {
  content: string;
  accentColor?: string;
}

export function NoteBodyWebView({
  content,
  accentColor = colors.maroon,
}: NoteBodyWebViewProps) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const [contentHeight, setContentHeight] = useState(48);

  const html = useMemo(
    () =>
      buildNoteDocumentHtml({
        content,
        accentColor,
        isDark,
        forPrint: false,
      }),
    [content, accentColor, isDark]
  );

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data);
      if (payload?.type === 'height' && typeof payload.height === 'number' && payload.height > 0) {
        setContentHeight(Math.ceil(payload.height));
      }
    } catch {}
  };

  return (
    <View style={[styles.wrap, { height: Math.max(48, contentHeight) }]}>
      <WebView
        source={{ html }}
        originWhitelist={['*']}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        textZoom={100}
        javaScriptEnabled
        domStorageEnabled={false}
        style={[
          styles.webView,
          { backgroundColor: isDark ? '#161212' : '#fffaf5' },
        ]}
        onMessage={handleMessage}
        onShouldStartLoadWithRequest={(request) => {
          const url = request?.url || '';
          if (
            url.startsWith('http://') ||
            url.startsWith('https://') ||
            url.startsWith('mailto:')
          ) {
            Linking.openURL(url).catch(() => {});
            return false;
          }
          return true;
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    overflow: 'hidden',
  },
  webView: {
    flex: 1,
    width: '100%',
  },
});

import { useEffect, useLayoutEffect, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { enableLegacyHeaderAppearance, Stack, useRouter, useSegments } from "expo-router";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { AuthProvider, useAuth } from "../contexts/AuthContext";
import { persistOptions, queryClient, subscribeAppFocus } from "../providers/queryClient";
import { setHttpFailureReporter } from "../providers/api";
import { reportHttpFailure, screenTemplate } from "../services/TicketService";
import TicketErrorBoundary from "../components/TicketErrorBoundary";

enableLegacyHeaderAppearance();

export default function RootLayout() {
  useEffect(() => subscribeAppFocus(), []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
        <KeyboardProvider preload={false}>
          <AuthProvider>
            <RootNavigator />
          </AuthProvider>
        </KeyboardProvider>
      </PersistQueryClientProvider>
    </GestureHandlerRootView>
  );
}

function RootNavigator() {
  const { loading, isAuthenticated } = useAuth();
  const [splashVisible, setSplashVisible] = useState(true);
  const segments = useSegments();
  const router = useRouter();
  const screen = screenTemplate(segments.join("/"));
  useLayoutEffect(() => {
    if (!isAuthenticated || __DEV__) return;
    setHttpFailureReporter((failure) => reportHttpFailure(failure, screen));
    return () => setHttpFailureReporter(null);
  }, [screen, isAuthenticated]);

  useEffect(() => {
    const timeout = setTimeout(() => setSplashVisible(false), 1200);
    return () => clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (loading || splashVisible) return;
    const protectedRoute = segments[0] === "(tabs)" || segments[0] === "report-problem";
    if (isAuthenticated && !protectedRoute) {
      router.replace("/orders");
    } else if (!isAuthenticated && protectedRoute) {
      router.replace("/");
    }
  }, [loading, splashVisible, isAuthenticated, segments, router]);

  if (loading || splashVisible) {
    return (
      <View style={styles.splash}>
        <StatusBar style="light" />
        <Image source={require("../assets/logo_pelluci.png")} resizeMode="contain" style={styles.logo} />
      </View>
    );
  }

  return (
    <>
      <StatusBar style="light" />
      <TicketErrorBoundary key={isAuthenticated ? "account" : "guest"} screen={screen}>
        <Stack initialRouteName="index" screenOptions={{ headerShown: false }}>
          <Stack.Screen
            name="report-problem"
            options={{
              presentation: "modal",
              headerShown: true,
              headerStyle: { backgroundColor: "#061d2d" },
              headerTintColor: "white",
            }}
          />
        </Stack>
      </TicketErrorBoundary>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  splash: { alignItems: "center", backgroundColor: "#061d2d", flex: 1, justifyContent: "center" },
  logo: { height: 110, width: 220 },
});

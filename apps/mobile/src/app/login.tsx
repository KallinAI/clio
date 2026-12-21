import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { UNREACHABLE } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { forgetPendingLogin, readPendingLogin, rememberPendingLogin } from "@/lib/pendingLogin";
import { space, type Theme, useTheme } from "@/lib/theme";

type Step = "email" | "code";

export default function LoginScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  // If a code was asked for a moment ago, open on the code step: you are probably back from your email.
  const [waitingFor] = useState(() => readPendingLogin());
  const [step, setStep] = useState<Step>(waitingFor ? "code" : "email");
  const [email, setEmail] = useState(waitingFor ?? "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const cleanEmail = email.trim().toLowerCase();
  const emailLooksValid = /^\S+@\S+\.\S+$/.test(cleanEmail);

  async function sendCode() {
    if (!emailLooksValid || busy) return;
    setBusy(true);
    setProblem(null);
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email: cleanEmail, type: "sign-in" });
    setBusy(false);
    if (error) {
      setProblem(error.status ? (error.message ?? "Could not send a code.") : UNREACHABLE);
      return;
    }
    rememberPendingLogin(cleanEmail);
    setCode("");
    setStep("code");
  }

  async function logIn() {
    if (code.length < 6 || busy) return;
    setBusy(true);
    setProblem(null);
    const { error } = await authClient.signIn.emailOtp({ email: cleanEmail, otp: code });
    setBusy(false);
    // On success the session changes and the app moves on by itself.
    if (error) setProblem(error.status ? "That code did not work. Check it, or ask for a new one." : UNREACHABLE);
    else forgetPendingLogin();
  }

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.center}>
        <View style={styles.card}>
          <Text style={styles.title}>Log My Life</Text>

          {step === "email" ? (
            <>
              <Text style={styles.label}>Email</Text>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                onSubmitEditing={sendCode}
                placeholder="you@example.com"
                placeholderTextColor={theme.muted}
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                autoFocus
                inputMode="email"
                returnKeyType="send"
              />
              <Button label="Email me a code" onPress={sendCode} disabled={!emailLooksValid} busy={busy} theme={theme} />
            </>
          ) : (
            <>
              <Text style={styles.hint}>
                If {cleanEmail} has an account, a 6-digit code is on its way. It works for 10 minutes.
              </Text>
              <Text style={styles.label}>Code</Text>
              <TextInput
                style={[styles.input, styles.codeInput]}
                value={code}
                onChangeText={(text) => setCode(text.replace(/\D/g, "").slice(0, 6))}
                onSubmitEditing={logIn}
                placeholder="000000"
                placeholderTextColor={theme.muted}
                autoComplete="one-time-code"
                autoFocus
                inputMode="numeric"
                maxLength={6}
                returnKeyType="go"
              />
              <Button label="Log in" onPress={logIn} disabled={code.length < 6} busy={busy} theme={theme} />
              <Pressable
                onPress={() => {
                  forgetPendingLogin();
                  setStep("email");
                  setProblem(null);
                }}
                hitSlop={8}
              >
                <Text style={styles.link}>Use a different email</Text>
              </Pressable>
            </>
          )}

          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Button(props: { label: string; onPress: () => void; disabled: boolean; busy: boolean; theme: Theme }) {
  const { theme } = props;
  const inactive = props.disabled || props.busy;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={inactive}
      accessibilityRole="button"
      style={({ pressed }) => ({
        backgroundColor: theme.accent,
        borderRadius: 12,
        paddingVertical: space.md,
        alignItems: "center",
        opacity: inactive ? 0.5 : pressed ? 0.85 : 1,
      })}
    >
      {props.busy ? (
        <ActivityIndicator color={theme.onAccent} />
      ) : (
        <Text style={{ color: theme.onAccent, fontSize: 16, fontWeight: "600" }}>{props.label}</Text>
      )}
    </Pressable>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    center: { flex: 1, justifyContent: "center", alignItems: "center", padding: space.xl },
    card: { width: "100%", maxWidth: 400, gap: space.md },
    title: { fontSize: 32, fontWeight: "700", color: theme.text, marginBottom: space.lg },
    label: { fontSize: 14, fontWeight: "600", color: theme.muted },
    hint: { fontSize: 15, lineHeight: 22, color: theme.muted },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      color: theme.text,
      borderRadius: 12,
      paddingHorizontal: space.lg,
      paddingVertical: space.md,
      fontSize: 17,
    },
    codeInput: { fontSize: 24, letterSpacing: 6, fontVariant: ["tabular-nums"] },
    link: { color: theme.accent, fontSize: 15, textAlign: "center", paddingVertical: space.sm },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}

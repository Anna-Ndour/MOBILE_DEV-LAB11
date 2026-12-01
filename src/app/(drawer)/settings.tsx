import { useState } from "react";
import { View, Text, Switch, Pressable, StyleSheet, Alert } from "react-native";
import { useAuth } from "@/context/auth";

export default function Settings() {
  const { user, profile, signOut } = useAuth();
  const [notifications, setNotifications] = useState(true);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOut();
    } catch (error) {
      Alert.alert(
        "Sign Out Error",
        error instanceof Error ? error.message : "Could not sign out."
      );
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <View style={styles.screen}>
      <View style={styles.accountCard}>
        <Text style={styles.sectionTitle}>Signed-in Account</Text>
        <Text style={styles.accountName}>
          {profile?.name ?? user?.email?.split("@")[0] ?? "DAUST Student"}
        </Text>
        {profile?.program ? (
          <Text style={styles.accountMeta}>{profile.program}</Text>
        ) : null}
        {user?.email ? (
          <Text style={styles.accountMeta}>{user.email}</Text>
        ) : null}
      </View>

      <View style={styles.row}>
        <Text style={styles.label}>Notifications</Text>
        <Switch value={notifications} onValueChange={setNotifications} />
      </View>

      <Pressable
        style={({ pressed }) => [
          styles.signOutButton,
          (pressed || isSigningOut) && styles.signOutPressed,
        ]}
        onPress={handleSignOut}
        disabled={isSigningOut}
      >
        <Text style={styles.signOutText}>
          {isSigningOut ? "Signing out..." : "Sign Out"}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    padding: 16,
    backgroundColor: "#ffffff",
  },
  accountCard: {
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748b",
    textTransform: "uppercase",
    marginBottom: 4,
  },
  accountName: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#0f172a",
  },
  accountMeta: {
    fontSize: 13,
    color: "#64748b",
    marginTop: 2,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#e2e8f0",
  },
  label: {
    fontSize: 16,
    color: "#0f172a",
  },
  signOutButton: {
    marginTop: 24,
    backgroundColor: "#dc2626",
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  signOutPressed: {
    opacity: 0.75,
  },
  signOutText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "600",
  },
});

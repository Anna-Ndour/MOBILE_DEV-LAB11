import { useEffect, useState } from "react";
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from "react-native";
import { Image } from "expo-image";
import { useLocalSearchParams, Stack, useRouter } from "expo-router";
import { CONTACTS, type Contact } from "@/data/contacts";
import { getUserById } from "@/services/database";

export default function ContactDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const staticContact = CONTACTS.find((c) => c.id === id) ?? null;
  const [contact, setContact] = useState<Contact | null>(staticContact);
  const [isLoading, setIsLoading] = useState(!staticContact && Boolean(id));

  useEffect(() => {
    if (!id) return;
    let active = true;

    const loadContact = async () => {
      try {
        const row = await getUserById(id);
        if (!active) return;
        if (row) {
          setContact({
            id: row.id,
            name: row.name,
            program: row.program ?? "DAUST Student",
          });
        }
      } catch (error) {
        console.warn("[ContactDetail] Could not load user from Supabase:", error);
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void loadContact();
    return () => {
      active = false;
    };
  }, [id]);

  if (isLoading) {
    return (
      <View style={styles.screen}>
        <ActivityIndicator size="small" color="#1a5276" />
      </View>
    );
  }

  if (!contact) {
    return (
      <View style={styles.screen}>
        <Text style={styles.missing}>Contact not found.</Text>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: contact.name }} />

      <Image
        source={`https://i.pravatar.cc/200?u=${encodeURIComponent(contact.id)}`}
        style={styles.avatar}
      />
      <Text style={styles.name}>{contact.name}</Text>
      <Text style={styles.program}>{contact.program}</Text>

      {/* open the chat with this contact's info as route params */}
      <Pressable
        style={styles.button}
        onPress={() =>
          router.navigate({
            pathname: "/contacts/chat",
            params: {
              contactId: contact.id,
              contactName: contact.name,
              contactProgram: contact.program,
            },
          })
        }
      >
        <Text style={styles.buttonLabel}>Send a message</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen:      { flex: 1, alignItems: "center", paddingTop: 32, gap: 8 },
  avatar:      { width: 120, height: 120, borderRadius: 60 },
  name:        { fontSize: 22, fontWeight: "bold" },
  program:     { fontSize: 15, color: "#666" },
  missing:     { color: "#888", paddingTop: 32 },
  button:      { backgroundColor: "#1a5276", paddingVertical: 12,
                 paddingHorizontal: 24, borderRadius: 24, marginTop: 16 },
  buttonLabel: { color: "#fff", fontWeight: "600" },
});

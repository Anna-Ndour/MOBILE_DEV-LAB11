import { useState, useMemo, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  Pressable,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link, useFocusEffect } from "expo-router";
import { CONTACTS, type Contact } from "@/data/contacts";
import { ContactRow } from "@/components/ContactRow";
import { useAuth } from "@/context/auth";
import { getAllUsers } from "@/services/database";

export default function Contacts() {
  const { userId } = useAuth();
  const [query, setQuery] = useState("");
  const [contacts, setContacts] = useState<Contact[]>(CONTACTS);
  const [isLoading, setIsLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      const loadUsers = async () => {
        try {
          const rows = await getAllUsers();
          if (!active) return;

          const mapped: Contact[] = rows
            .filter((u) => u.id !== userId)
            .map((u) => ({
              id: u.id,
              name: u.name,
              program: u.program ?? "DAUST Student",
            }));

          if (mapped.length > 0) {
            setContacts(mapped);
          }
        } catch (error) {
          console.warn("[Contacts] Falling back to static contacts:", error);
        } finally {
          if (active) setIsLoading(false);
        }
      };

      void loadUsers();
      return () => {
        active = false;
      };
    }, [userId])
  );

  const filtered = useMemo(
    () =>
      contacts.filter((c) =>
        c.name.toLowerCase().includes(query.trim().toLowerCase())
      ),
    [contacts, query]
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <FlatList
        data={filtered}
        keyExtractor={(c) => c.id}
        renderItem={({ item }) => (
          <Link
            href={{ pathname: "/contacts/[id]", params: { id: item.id } }}
            asChild
          >
            <Pressable>
              <ContactRow contact={item} />
            </Pressable>
          </Link>
        )}
        ListHeaderComponent={
          <View>
            <View style={styles.headerRow}>
              <Text style={styles.h1}>Contacts</Text>
              <View style={styles.headerRight}>
                <Text style={styles.count}>({filtered.length})</Text>
                <Link href="/new-message" asChild>
                  <Pressable>
                    <Text style={styles.action}>New</Text>
                  </Pressable>
                </Link>
              </View>
            </View>
            <TextInput
              style={styles.search}
              placeholder="Search…"
              value={query}
              onChangeText={setQuery}
            />
          </View>
        }
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          isLoading ? (
            <View style={styles.loading}>
              <ActivityIndicator size="small" color="#1a5276" />
            </View>
          ) : (
            <Text style={styles.empty}>
              No contact matches &ldquo;{query}&rdquo;.
            </Text>
          )
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ padding: 16 }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#fff",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 8,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  h1: {
    fontSize: 22,
    fontWeight: "bold",
    color: "#1a5276",
  },
  count: {
    color: "#888",
  },
  action: {
    color: "#1a5276",
    fontWeight: "600",
  },
  search: {
    height: 40,
    borderWidth: 1,
    borderColor: "#ccc",
    borderRadius: 20,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  separator: {
    height: 1,
    backgroundColor: "#e5e5e5",
  },
  loading: {
    paddingVertical: 32,
    alignItems: "center",
  },
  empty: {
    textAlign: "center",
    color: "#888",
    paddingVertical: 32,
  },
});

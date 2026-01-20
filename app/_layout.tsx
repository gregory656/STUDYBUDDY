import React, { useState, useEffect, useCallback } from "react";
import {
  SafeAreaView,
  View,
  Text,
  TextInput,
  Button,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  Platform,
  Alert,
  ScrollView,
} from "react-native";
import * as FileSystem from "expo-file-system";
import { WebView } from "react-native-webview";

// Firebase imports
import { initializeApp } from "firebase/app";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut,
  User,
} from "firebase/auth";
import {
  getFirestore,
  collection,
  query,
  orderBy,
  getDocs,
} from "firebase/firestore";

/* ===== Firebase config ===== */
const firebaseConfig = {
  apiKey: "AIzaSyAB574HJP2geFERNgJHsXBHLJUYVM_ucQo",
  authDomain: "vigil-edge.firebaseapp.com",
  projectId: "vigil-edge",
  storageBucket: "vigil-edge.firebasestorage.app",
  messagingSenderId: "18389138692",
  appId: "1:18389138692:web:76777652528b94e93ca451",
  measurementId: "G-M43N419EZM"
};

/* ===== Initialize Firebase ===== */
const app = initializeApp(firebaseConfig);
const auth = getAuth();
const db = getFirestore();

/* ===== Main Component ===== */
export default function Layout({ children }: { children?: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [jobs, setJobs] = useState<any[]>([]);
  const [pdfs, setPdfs] = useState<any[]>([]);
  const [localPdfs, setLocalPdfs] = useState<{[key: string]: string}>({});
  const [selectedPdf, setSelectedPdf] = useState<string>("");
  const [selectedJob, setSelectedJob] = useState<any | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [showAllPdfs, setShowAllPdfs] = useState<boolean>(false);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => setUser(u));
    return unsubscribe;
  }, []);

  // Fetch PDFs
  const fetchPdfs = async () => {
    try {
      const q = query(collection(db, "pdfs"), orderBy("createdAt", "desc"));
      const snapshot = await getDocs(q);
      const list: any[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...doc.data() });
      });
      setPdfs(list);
      return list;
    } catch (err) {
      console.error(err);
      Alert.alert("Error", "Failed to fetch PDFs");
      return [];
    }
  };

  // Fetch Jobs
  const fetchJobs = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      const q = query(collection(db, "jobs"), orderBy("createdAt", "desc"));
      const snapshot = await getDocs(q);
      const list: any[] = [];
      snapshot.forEach((doc) => {
        const job = { id: doc.id, ...doc.data() } as any;
        if (job.technicianId === user.uid) {
          list.push(job);
        }
      });
      setJobs(list);
      // Sync PDFs for jobs
      await syncPdfsForJobs(list);
    } catch (err) {
      console.error(err);
      Alert.alert("Error", "Failed to fetch jobs");
    }
    setIsLoading(false);
  }, [user]);

  // Sync PDFs for jobs
  const syncPdfsForJobs = useCallback(async (jobList: any[]) => {
    setIsSyncing(true);
    if (Platform.OS === 'web') {
      // No local file system on web
      setLocalPdfs({});
      setIsSyncing(false);
      return;
    }
    const allPdfIds = new Set<string>();
    jobList.forEach(job => {
      if (job.assignedPdfs) {
        job.assignedPdfs.forEach((id: string) => allPdfIds.add(id));
      }
    });
    const allPdfs = await fetchPdfs();
    const assignedPdfs = allPdfs.filter(pdf => allPdfIds.has(pdf.id));

    // Load local versions
    const versionsPath = (FileSystem as any).documentDirectory + 'pdfVersions.json';
    let localVersions: {[key: string]: number} = {};
    try {
      const versionsContent = await FileSystem.readAsStringAsync(versionsPath);
      localVersions = JSON.parse(versionsContent);
    } catch (e) {
      // File doesn't exist or invalid, start empty
    }

    // Ensure pdfs directory exists
    const pdfDir = (FileSystem as any).documentDirectory + 'pdfs/';
    await FileSystem.makeDirectoryAsync(pdfDir, { intermediates: true });

    const newLocalPdfs: {[key: string]: string} = {};
    const updatedVersions: {[key: string]: number} = {};
    for (const pdf of assignedPdfs) {
      const localPath = pdfDir + pdf.title;
      const fileInfo = await FileSystem.getInfoAsync(localPath);
      const dbVersion = pdf.version || 1; // Assume version field exists, default 1
      if (!fileInfo.exists || (localVersions[pdf.id] || 0) < dbVersion) {
        try {
          await FileSystem.downloadAsync(pdf.url, localPath);
          newLocalPdfs[pdf.id] = localPath;
          updatedVersions[pdf.id] = dbVersion;
        } catch (e) {
          console.error("Failed to download", pdf.title, e);
          Alert.alert("Sync Error", `Failed to download ${pdf.title}`);
        }
      } else {
        newLocalPdfs[pdf.id] = localPath;
        updatedVersions[pdf.id] = localVersions[pdf.id];
      }
    }

    // Save updated versions
    await FileSystem.writeAsStringAsync(versionsPath, JSON.stringify(updatedVersions));

    setLocalPdfs(newLocalPdfs);
    setIsSyncing(false);
  }, []);

  useEffect(() => {
    if (user) {
      fetchJobs();
    }
  }, [user, fetchJobs]);

  // Sign Up
  const handleSignUp = async () => {
    if (!email || !password) return Alert.alert("Error", "Fill all fields");
    try {
      setIsLoading(true);
      await createUserWithEmailAndPassword(auth, email, password);
    } catch (err: any) {
      Alert.alert("Error", err.message);
    }
    setIsLoading(false);
  };

  // Login
  const handleLogin = async () => {
    if (!email || !password) return Alert.alert("Error", "Fill all fields");
    try {
      setIsLoading(true);
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err: any) {
      Alert.alert("Error", err.message);
    }
    setIsLoading(false);
  };

  // Logout
  const handleLogout = async () => {
    await signOut(auth);
  };



  // Render
  if (!user) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.title}>StudyHub Login / Sign Up</Text>
        <TextInput
          style={styles.input}
          placeholder="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
        />
        <TextInput
          style={styles.input}
          placeholder="Password"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />
        <Button title="Login" onPress={handleLogin} />
        <View style={{ height: 10 }} />
        <Button title="Sign Up" onPress={handleSignUp} />
        {isLoading && <ActivityIndicator style={{ marginTop: 10 }} />}
      </SafeAreaView>
    );
  }

  if (selectedJob) {
    const jobPdfs = pdfs.filter(pdf => selectedJob.assignedPdfs?.includes(pdf.id));
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.title}>{selectedJob.title}</Text>
        <Text>{selectedJob.description}</Text>
        <Button title="Back to Jobs" onPress={() => setSelectedJob(null)} />
        <FlatList
          data={jobPdfs}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <View style={styles.pdfItem}>
              <Text style={styles.pdfTitle}>{item.title}</Text>
              <Button title="View" onPress={() => setSelectedPdf(localPdfs[item.id] || item.url)} />
            </View>
          )}
        />
        {selectedPdf ? (
          <View style={{ flex: 1, marginTop: 10 }}>
            <Button title="Close PDF" onPress={() => setSelectedPdf("")} />
            <WebView source={{ uri: selectedPdf }} style={{ flex: 1 }} />
          </View>
        ) : null}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContainer}>
        <View style={styles.header}>
          <Text style={styles.title}>StudyHub</Text>
          <Text style={styles.subtitle}>Field Technician Portal</Text>
          <Text style={styles.welcome}>Welcome, {user.email}</Text>
          <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
            <Text style={styles.logoutText}>Logout</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Sync Status</Text>
          {isSyncing ? (
            <View style={styles.status}>
              <ActivityIndicator size="small" color="#007bff" />
              <Text style={styles.statusText}>Syncing manuals...</Text>
            </View>
          ) : (
            <View style={styles.status}>
              <Text style={styles.statusText}>All manuals synced</Text>
            </View>
          )}
          <TouchableOpacity style={styles.button} onPress={() => syncPdfsForJobs(jobs)}>
            <Text style={styles.buttonText}>Manual Sync</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Assigned Jobs ({jobs.length})</Text>
          {jobs.length === 0 ? (
            <Text style={styles.emptyText}>No jobs assigned yet.</Text>
          ) : (
            jobs.map((item) => (
              <TouchableOpacity key={item.id} onPress={() => setSelectedJob(item)} style={styles.jobItem}>
                <Text style={styles.jobTitle}>{item.title}</Text>
                <Text style={styles.jobDesc}>{item.description}</Text>
              </TouchableOpacity>
            ))
          )}
        </View>

        <View style={styles.section}>
          <TouchableOpacity onPress={() => setShowAllPdfs(!showAllPdfs)} style={styles.toggleButton}>
            <Text style={styles.sectionTitle}>Synced Manuals ({Object.keys(localPdfs).length})</Text>
          </TouchableOpacity>
          {showAllPdfs && (
            Object.keys(localPdfs).length === 0 ? (
              <Text style={styles.emptyText}>No manuals synced yet.</Text>
            ) : (
              Object.entries(localPdfs).map(([id, path]) => {
                const pdf = pdfs.find(p => p.id === id);
                return (
                  <View key={id} style={styles.pdfItem}>
                    <Text style={styles.pdfTitle}>{pdf?.title || 'Unknown'}</Text>
                    <TouchableOpacity onPress={() => setSelectedPdf(path)} style={styles.viewButton}>
                      <Text style={styles.viewText}>View</Text>
                    </TouchableOpacity>
                  </View>
                );
              })
            )
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/* ===== Styles ===== */
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  scrollView: {
    flex: 1,
  },
  scrollContainer: {
    paddingTop: 20,
    paddingHorizontal: 16,
    paddingBottom: 20,
  },
  header: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 10,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#333',
    textAlign: 'center',
    marginBottom: 5,
  },
  subtitle: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginBottom: 10,
  },
  welcome: {
    fontSize: 14,
    color: '#555',
    textAlign: 'center',
    marginBottom: 15,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#dc3545',
    padding: 10,
    borderRadius: 5,
    alignSelf: 'center',
  },
  logoutText: {
    color: '#fff',
    marginLeft: 5,
    fontWeight: 'bold',
  },
  section: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 10,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 10,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  statusText: {
    marginLeft: 10,
    fontSize: 16,
    color: '#555',
  },
  button: {
    backgroundColor: '#007bff',
    padding: 12,
    borderRadius: 5,
    alignItems: 'center',
  },
  buttonText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
  },
  toggleButton: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 16,
    color: '#999',
    textAlign: 'center',
    marginTop: 10,
  },
  jobItem: {
    backgroundColor: '#f8f9fa',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#007bff',
  },
  jobHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 5,
  },
  jobTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginLeft: 8,
  },
  jobDesc: {
    fontSize: 14,
    color: '#666',
  },
  pdfItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  pdfHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  pdfTitle: {
    fontSize: 16,
    color: '#333',
    marginLeft: 8,
  },
  viewButton: {
    backgroundColor: '#28a745',
    padding: 8,
    borderRadius: 5,
  },
  viewText: {
    color: '#fff',
    fontWeight: 'bold',
  },
  input: {
    borderWidth: 1,
    borderColor: '#999',
    padding: 10,
    marginBottom: 10,
    borderRadius: 5,
  },
});
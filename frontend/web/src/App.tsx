import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface AuditData {
  id: string;
  name: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [audits, setAudits] = useState<AuditData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingAudit, setCreatingAudit] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending" as const, 
    message: "" 
  });
  const [newAuditData, setNewAuditData] = useState({ name: "", value1: "", value2: "", description: "" });
  const [selectedAudit, setSelectedAudit] = useState<AuditData | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterVerified, setFilterVerified] = useState(false);
  const [userHistory, setUserHistory] = useState<string[]>([]);
  const [stats, setStats] = useState({ total: 0, verified: 0, totalValue: 0 });
  const [showHistory, setShowHistory] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting} = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) {
        return;
      }
      if (isInitialized) {
        return;
      }
      if (fhevmInitializing) {
        return;
      }
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('Failed to initialize FHEVM:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };
    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };
    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        console.warn('No contract available');
        setAudits([]);
        return;
      }
      const businessIds = await contract.getAllBusinessIds();
      const auditsList: AuditData[] = [];
      let verifiedCount = 0;
      let totalValue = 0;
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          const audit: AuditData = {
            id: businessId,
            name: businessData.name,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          };
          auditsList.push(audit);
          if (businessData.isVerified) {
            verifiedCount++;
            totalValue += Number(businessData.decryptedValue) || 0;
          }
        } catch (e) {
          console.error('Error loading business data:', e);
        }
      }
      setAudits(auditsList);
      setStats({ total: auditsList.length, verified: verifiedCount, totalValue });
    } catch (e) {
      console.error('Failed to load data from blockchain:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setAudits([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Please connect your wallet" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM initializing" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setShowCreateModal(true);
  };

  const createAudit = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setCreatingAudit(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating audit..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract");
      const encryptedValue = parseInt(newAuditData.value1) || 0;
      const businessId = `audit-${Date.now()}`;
      const encryptedResult = await encrypt(contractAddress, address, encryptedValue);
      const tx = await contract.createBusinessData(
        businessId,
        newAuditData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newAuditData.value2) || 0,
        0,
        newAuditData.description
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Confirming..." });
      await tx.wait();
      setTransactionStatus({ visible: true, status: "success", message: "Audit created!" });
      addUserHistory(`Created audit: ${newAuditData.name}`);
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      await loadData();
      setShowCreateModal(false);
      setNewAuditData({ name: "", value1: "", value2: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Submission failed";
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingAudit(false); 
    }
  };

  const handleDecryptClick = async (businessId: string) => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    return await decryptData(businessId);
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        return storedValue;
      }
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying..." });
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      await loadData();
      addUserHistory(`Decrypted audit: ${businessId}`);
      setTransactionStatus({ visible: true, status: "success", message: "Decrypted successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      return Number(clearValue);
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadData();
        return null;
      }
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
  };

  const addUserHistory = (action: string) => {
    const timestamp = new Date().toLocaleTimeString();
    setUserHistory(prev => [`[${timestamp}] ${action}`, ...prev.slice(0, 9)]);
  };

  const callIsAvailable = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      const result = await contract.isAvailable();
      if (result) {
        setTransactionStatus({ visible: true, status: "success", message: "Contract is available" });
        addUserHistory("Checked contract availability");
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const filteredAudits = audits.filter(audit => {
    const matchesSearch = audit.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                         audit.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesFilter = !filterVerified || audit.isVerified;
    return matchesSearch && matchesFilter;
  });

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading Cipher DAO Audit...</p>
    </div>
  );

  return (
    <div className="app-container">
      <div className="center-node">
        <div className="node-content">
          <h1>Cipher DAO Audit</h1>
          <p>Homomorphic Relationship Analysis</p>
          <div className="node-actions">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
            <button onClick={callIsAvailable} className="glow-btn">Check Contract</button>
            <button onClick={handleCreateClick} className="glow-btn">New Audit</button>
            <button onClick={() => setShowHistory(!showHistory)} className="glow-btn">History</button>
          </div>
        </div>
      </div>

      <div className="radial-layout">
        <div className="ring ring-1">
          <div className="ring-section">
            <h3>Audit Stats</h3>
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-value">{stats.total}</div>
                <div className="stat-label">Total Audits</div>
              </div>
              <div className="stat-card">
                <div className="stat-value">{stats.verified}</div>
                <div className="stat-label">Verified</div>
              </div>
              <div className="stat-card">
                <div className="stat-value">{stats.totalValue}</div>
                <div className="stat-label">Total Value</div>
              </div>
            </div>
          </div>

          <div className="ring-section">
            <h3>Search & Filter</h3>
            <div className="search-filter">
              <input 
                type="text" 
                placeholder="Search audits..." 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="search-input"
              />
              <label className="filter-toggle">
                <input 
                  type="checkbox" 
                  checked={filterVerified}
                  onChange={(e) => setFilterVerified(e.target.checked)}
                />
                <span>Verified Only</span>
              </label>
            </div>
          </div>
        </div>

        <div className="ring ring-2">
          <div className="audit-list">
            <div className="list-header">
              <h3>Audit Records</h3>
              <button onClick={loadData} className="refresh-btn" disabled={isRefreshing}>
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
            {filteredAudits.length === 0 ? (
              <div className="empty-list">
                <p>No audit records found</p>
                <button onClick={handleCreateClick} className="glow-btn">Create First Audit</button>
              </div>
            ) : (
              <div className="list-items">
                {filteredAudits.map((audit, index) => (
                  <div 
                    className={`audit-item ${audit.isVerified ? 'verified' : ''}`} 
                    key={index}
                    onClick={() => setSelectedAudit(audit)}
                  >
                    <div className="audit-header">
                      <span className="audit-name">{audit.name}</span>
                      <span className={`audit-status ${audit.isVerified ? 'verified' : 'pending'}`}>
                        {audit.isVerified ? '✓ Verified' : '○ Pending'}
                      </span>
                    </div>
                    <div className="audit-description">{audit.description}</div>
                    <div className="audit-meta">
                      <span>Creator: {audit.creator.substring(0, 6)}...{audit.creator.substring(38)}</span>
                      <span>Score: {audit.publicValue1}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="ring ring-3">
          <div className="compliance-viz">
            <h3>Compliance Visualization</h3>
            <div className="viz-container">
              {audits.slice(0, 5).map((audit, index) => (
                <div key={index} className="viz-bar">
                  <div className="viz-label">{audit.name.substring(0, 10)}</div>
                  <div className="viz-track">
                    <div 
                      className="viz-fill" 
                      style={{ width: `${Math.min(100, audit.publicValue1 * 10)}%` }}
                    >
                      <span className="viz-value">{audit.publicValue1}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {showHistory && (
            <div className="history-panel">
              <h3>Operation History</h3>
              <div className="history-list">
                {userHistory.length === 0 ? (
                  <p>No operations yet</p>
                ) : (
                  userHistory.map((entry, index) => (
                    <div key={index} className="history-entry">{entry}</div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Create Audit</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-btn">&times;</button>
            </div>
            <div className="modal-body">
              <div className="fhe-notice">
                <strong>FHE 🔐 Encryption</strong>
                <p>Value 1 will be encrypted with Zama FHE (Integer only)</p>
              </div>
              <div className="form-group">
                <label>Audit Name</label>
                <input 
                  type="text" 
                  value={newAuditData.name} 
                  onChange={(e) => setNewAuditData({...newAuditData, name: e.target.value})} 
                  placeholder="Enter name..." 
                />
              </div>
              <div className="form-group">
                <label>Encrypted Value (Integer)</label>
                <input 
                  type="number" 
                  value={newAuditData.value1} 
                  onChange={(e) => setNewAuditData({...newAuditData, value1: e.target.value})} 
                  placeholder="Enter value..." 
                />
                <div className="hint">FHE Encrypted</div>
              </div>
              <div className="form-group">
                <label>Public Score (1-100)</label>
                <input 
                  type="number" 
                  min="1" 
                  max="100" 
                  value={newAuditData.value2} 
                  onChange={(e) => setNewAuditData({...newAuditData, value2: e.target.value})} 
                  placeholder="Enter score..." 
                />
                <div className="hint">Public Data</div>
              </div>
              <div className="form-group">
                <label>Description</label>
                <textarea 
                  value={newAuditData.description} 
                  onChange={(e) => setNewAuditData({...newAuditData, description: e.target.value})} 
                  placeholder="Enter description..." 
                />
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createAudit} 
                disabled={creatingAudit || isEncrypting || !newAuditData.name || !newAuditData.value1} 
                className="submit-btn"
              >
                {creatingAudit || isEncrypting ? "Processing..." : "Create Audit"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedAudit && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>Audit Details</h2>
              <button onClick={() => setSelectedAudit(null)} className="close-btn">&times;</button>
            </div>
            <div className="modal-body">
              <div className="detail-grid">
                <div className="detail-item">
                  <span>Name:</span>
                  <strong>{selectedAudit.name}</strong>
                </div>
                <div className="detail-item">
                  <span>Creator:</span>
                  <strong>{selectedAudit.creator.substring(0, 6)}...{selectedAudit.creator.substring(38)}</strong>
                </div>
                <div className="detail-item">
                  <span>Created:</span>
                  <strong>{new Date(selectedAudit.timestamp * 1000).toLocaleDateString()}</strong>
                </div>
                <div className="detail-item">
                  <span>Public Score:</span>
                  <strong>{selectedAudit.publicValue1}</strong>
                </div>
                <div className="detail-item">
                  <span>Encrypted Value:</span>
                  <strong>
                    {selectedAudit.isVerified ? 
                      `${selectedAudit.decryptedValue} (Verified)` : 
                      "🔒 FHE Encrypted"
                    }
                  </strong>
                </div>
                <div className="detail-item">
                  <span>Status:</span>
                  <strong className={selectedAudit.isVerified ? 'verified' : 'pending'}>
                    {selectedAudit.isVerified ? 'Verified' : 'Pending Verification'}
                  </strong>
                </div>
              </div>
              <div className="detail-description">
                <h4>Description</h4>
                <p>{selectedAudit.description}</p>
              </div>
              {!selectedAudit.isVerified && isConnected && (
                <button 
                  onClick={() => handleDecryptClick(selectedAudit.id)}
                  className="decrypt-btn"
                  disabled={fheIsDecrypting}
                >
                  {fheIsDecrypting ? "Decrypting..." : "Decrypt & Verify"}
                </button>
              )}
            </div>
            <div className="modal-footer">
              <button onClick={() => setSelectedAudit(null)} className="close-btn">Close</button>
            </div>
          </div>
        </div>
      )}

      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className={`transaction-content ${transactionStatus.status}`}>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
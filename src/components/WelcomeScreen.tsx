export default function WelcomeScreen({ onStart }: { onStart: () => void }) {
  return (
    <div className="min-h-screen bg-white flex flex-col items-center justify-center">
      <div className="text-center">
        <img
          src="logo_transparent.png"
          alt="NANI TOOL Logo"
        />
        <button
          onClick={onStart}
          className="bg-blue-800 hover:bg-blue-900 text-white font-bold py-3 px-6 "
        >
          Start NANI TOOL
        </button>
      </div>
    </div>
  );
}
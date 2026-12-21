// Feedback.jsx

import React, { useState } from "react";
import TableComponent from "../components/TableComponent";
import { useAdminPage } from "../useAdminPage.js";

const Feedback = ({ isDarkMode }) => {
  const [page, setPage] = useState(1);
  const result = useAdminPage("feedback", page);
  // Define the columns for the feedback table
  const feedbackColumns = [
    { header: "Name", field: "name" },
    { header: "Email", field: "email" },
    { header: "Message", field: "message" },
    { header: "Date", field: "createdAt" },
  ];

  return (
    <div className="admin-page m-1 md:m-5">
      <h2 className="admin-fade-up text-3xl font-bold mb-6 text-sky-700 dark:text-sky-400">Feedback</h2>
      <TableComponent
        columns={feedbackColumns}
        data={result.data}
        loading={result.loading}
        isDarkMode={isDarkMode}
        page={page} total={result.total} onPageChange={setPage} error={result.error}
      />
    </div>
  );
};

export default Feedback;
